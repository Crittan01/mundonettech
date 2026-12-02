import ts from "typescript";

const sourcePattern = /\.(?:[cm]?[jt]sx?)$/i;
const scopePattern = /^(?:apps\/web\/(?:components|app)\/|packages\/core\/src\/admin-help\.ts$)/;
const declarationPattern = /\.d\.[cm]?ts$/i;
const forbiddenUiTermPattern =
  /(?<![\p{L}\p{N}_])(?:centavos?|bps|puntos?\s+b[áa]sicos?|minutos?\s+desde\s+medianoche|c[óo]digos?\s+DANE\s+separados?\s+por\s+comas?|(?:entrega\s+local|zonas?)\s+flex)(?![\p{L}\p{N}_])/iu;
const uiCopyProperties = new Set([
  "__html",
  "alt",
  "ariadescription",
  "arialabel",
  "ariavaluetext",
  "badgetext",
  "body",
  "buttontext",
  "caption",
  "checklist",
  "description",
  "emptystate",
  "error",
  "heading",
  "help",
  "helpertext",
  "helptext",
  "hint",
  "impact",
  "label",
  "message",
  "nooptionstext",
  "note",
  "notes",
  "notice",
  "placeholder",
  "purpose",
  "securitynotes",
  "securitytip",
  "subheading",
  "subtitle",
  "summary",
  "text",
  "title",
  "tooltip",
  "warning",
]);
const uiCopySuffixPattern =
  /(?:caption|description|error|help|helpertext|hint|label|message|placeholder|title|tooltip)$/;
const inputDescriptorProperties = new Set([
  "defaultValue",
  "description",
  "digitsOnly",
  "inputMode",
  "label",
  "max",
  "maxLength",
  "min",
  "minLength",
  "pattern",
  "placeholder",
  "step",
]);
const numericModes = new Set(["decimal", "numeric", "tel"]);
const numericSanitizerNamePattern =
  /^(?:format|normalize|sanitize)[a-z0-9_]*(?:bps|code|coordinate|cop|currency|digit|document|duration|gs1|integer|nit|number|numeric|otp|percentage|phone|postal|time|totp)[a-z0-9_]*$/i;
const nonDigitReplacementPattern = /^\/(?:\\D|\[\\D\]|\[\^(?:\\d|0-9)[^\]]*\])\/[a-z]*$/i;
const numericValidationPattern = /(?:\\D|\\d|\[0-9)/;

function slash(value) {
  return value.replaceAll("\\", "/");
}

function normalizedPropertyName(name) {
  return name.replaceAll(/[-_]/g, "").toLowerCase();
}

function isUiCopyProperty(name) {
  const normalized = normalizedPropertyName(name);
  return uiCopyProperties.has(normalized) || uiCopySuffixPattern.test(normalized);
}

function propertyName(name) {
  if (
    ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNoSubstitutionTemplateLiteral(name) ||
    ts.isNumericLiteral(name)
  ) {
    return name.text;
  }
  return null;
}

function scriptKind(file) {
  if (/\.tsx$/i.test(file)) return ts.ScriptKind.TSX;
  if (/\.jsx$/i.test(file)) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/i.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function isFunctionLike(node) {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  );
}

function unwrapExpression(node) {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current)
  ) {
    current = current.expression;
  }
  if (ts.isJsxExpression(current) && current.expression) {
    return unwrapExpression(current.expression);
  }
  return current;
}

function addIndexed(index, name, node) {
  const declarations = index.get(name) ?? [];
  declarations.push(node);
  index.set(name, declarations);
}

function containsNode(container, node) {
  let current = node;
  while (current) {
    if (current === container) return true;
    current = current.parent;
  }
  return false;
}

function declarationScope(declaration, blockScoped) {
  let current = declaration.parent;
  while (current) {
    if (ts.isSourceFile(current) || isFunctionLike(current)) return current;
    if (
      blockScoped &&
      (ts.isBlock(current) ||
        ts.isForStatement(current) ||
        ts.isForInStatement(current) ||
        ts.isForOfStatement(current))
    ) {
      return current;
    }
    current = current.parent;
  }
  return null;
}

function variableDeclarationScope(declaration) {
  const blockScoped = (declaration.parent.flags & ts.NodeFlags.BlockScoped) !== 0;
  return declarationScope(declaration, blockScoped);
}

function distanceFromScope(scope, node) {
  let current = node;
  let distance = 0;
  while (current && current !== scope) {
    current = current.parent;
    distance += 1;
  }
  return current === scope ? distance : -1;
}

function nearestDeclaration(declarations, identifier, scopeForDeclaration) {
  let nearest = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  let ambiguous = false;

  for (const declaration of declarations ?? []) {
    const scope = scopeForDeclaration(declaration);
    if (!scope || !containsNode(scope, identifier)) continue;
    const distance = distanceFromScope(scope, identifier);
    if (distance < 0) continue;
    if (distance < nearestDistance) {
      nearest = declaration;
      nearestDistance = distance;
      ambiguous = false;
    } else if (distance === nearestDistance && declaration !== nearest) {
      ambiguous = true;
    }
  }

  return ambiguous ? null : nearest;
}

function enclosingFunction(node) {
  let current = node.parent;
  while (current) {
    if (isFunctionLike(current)) return current;
    current = current.parent;
  }
  return null;
}

function inputTagName(tagName) {
  return /(?:^|\.)input$/i.test(tagName);
}

function callName(expression) {
  const callee = unwrapExpression(expression);
  if (ts.isIdentifier(callee) || ts.isPropertyAccessExpression(callee)) {
    return ts.isIdentifier(callee) ? callee.text : callee.name.text;
  }
  return null;
}

function compareDiagnostics(left, right) {
  return (
    left.file.localeCompare(right.file) ||
    left.line - right.line ||
    left.column - right.column ||
    left.category.localeCompare(right.category) ||
    left.message.localeCompare(right.message)
  );
}

export function isUxPokaYokeSource(file) {
  const normalized = slash(file).replace(/^\.\//, "");
  return (
    scopePattern.test(normalized) &&
    sourcePattern.test(normalized) &&
    !declarationPattern.test(normalized)
  );
}

export function analyzeUxPokaYokeSource(file, text) {
  const normalizedFile = slash(file).replace(/^\.\//, "");
  const sourceFile = ts.createSourceFile(
    normalizedFile,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(normalizedFile),
  );
  const variables = new Map();
  const functions = new Map();
  const diagnostics = [];
  const diagnosticKeys = new Set();
  const jsxFrames = [];
  const componentStack = new Set();

  function collectDeclarations(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      addIndexed(variables, node.name.text, node);
    }
    if (ts.isFunctionDeclaration(node) && node.name) {
      addIndexed(functions, node.name.text, node);
    }
    ts.forEachChild(node, collectDeclarations);
  }

  collectDeclarations(sourceFile);

  function resolveVariable(identifier) {
    return nearestDeclaration(variables.get(identifier.text), identifier, variableDeclarationScope);
  }

  function resolveFunctionDeclaration(identifier) {
    return nearestDeclaration(functions.get(identifier.text), identifier, (declaration) =>
      declarationScope(declaration, true),
    );
  }

  function resolveLocalFunction(expression) {
    const callee = unwrapExpression(expression);
    if (isFunctionLike(callee)) return callee;
    if (!ts.isIdentifier(callee)) return null;

    const functionDeclaration = resolveFunctionDeclaration(callee);
    const variable = resolveVariable(callee);
    const variableFunction =
      variable?.initializer && isFunctionLike(unwrapExpression(variable.initializer))
        ? unwrapExpression(variable.initializer)
        : null;
    if (functionDeclaration && variableFunction) {
      const functionDistance = distanceFromScope(
        declarationScope(functionDeclaration, true),
        callee,
      );
      const variableDistance = distanceFromScope(variableDeclarationScope(variable), callee);
      return variableDistance >= 0 && (functionDistance < 0 || variableDistance < functionDistance)
        ? variableFunction
        : functionDeclaration;
    }
    return functionDeclaration ?? variableFunction;
  }

  function frameProperty(identifier) {
    let current = identifier.parent;
    while (current) {
      if (isFunctionLike(current)) {
        for (let index = jsxFrames.length - 1; index >= 0; index -= 1) {
          const frame = jsxFrames[index];
          if (frame.functionNode === current && frame.values.has(identifier.text)) {
            return { found: true, value: frame.values.get(identifier.text) };
          }
        }
      }
      current = current.parent;
    }
    return { found: false, value: null };
  }

  function frameObjectMap(identifier) {
    let current = identifier.parent;
    while (current) {
      if (isFunctionLike(current)) {
        for (let index = jsxFrames.length - 1; index >= 0; index -= 1) {
          const frame = jsxFrames[index];
          if (frame.functionNode !== current) continue;
          const object = frame.objects.get(identifier.text);
          if (object) return object;
        }
      }
      current = current.parent;
    }
    return null;
  }

  function frameObjectProperty(identifier, requestedName) {
    const object = frameObjectMap(identifier);
    if (object?.has(requestedName)) {
      return { found: true, value: object.get(requestedName).value };
    }
    return { found: false, value: null };
  }

  function objectProperty(object, requestedName) {
    for (const property of object.properties) {
      if (ts.isPropertyAssignment(property) && propertyName(property.name) === requestedName) {
        return property.initializer;
      }
      if (ts.isShorthandPropertyAssignment(property) && property.name.text === requestedName) {
        return property.name;
      }
    }
    return null;
  }

  function resolveObjectLiteral(node, seen = new Set()) {
    if (!node || typeof node === "boolean" || seen.has(node)) return null;
    const nextSeen = new Set(seen).add(node);
    const expression = unwrapExpression(node);
    if (ts.isObjectLiteralExpression(expression)) return expression;
    if (!ts.isIdentifier(expression)) return null;

    const declaration = resolveVariable(expression);
    if (declaration?.initializer) {
      return resolveObjectLiteral(declaration.initializer, nextSeen);
    }
    const inherited = frameProperty(expression);
    return inherited.found && inherited.value
      ? resolveObjectLiteral(inherited.value, nextSeen)
      : null;
  }

  function resolvePropertyExpression(node, seen) {
    const requestedName = ts.isPropertyAccessExpression(node)
      ? node.name.text
      : ts.isStringLiteral(node.argumentExpression) ||
          ts.isNoSubstitutionTemplateLiteral(node.argumentExpression)
        ? node.argumentExpression.text
        : null;
    if (requestedName === null) return null;

    const target = unwrapExpression(node.expression);
    if (ts.isIdentifier(target)) {
      const inheritedObject = frameObjectProperty(target, requestedName);
      if (inheritedObject.found) return inheritedObject.value;
    }
    const object = resolveObjectLiteral(target, seen);
    return object ? objectProperty(object, requestedName) : null;
  }

  function mergeStringStates(states) {
    const values = new Set();
    let complete = true;
    for (const state of states) {
      for (const value of state.values) values.add(value);
      if (!state.complete) complete = false;
    }
    return { complete, values: [...values] };
  }

  function concatStringStates(left, right) {
    if (left.values.length === 0 || right.values.length === 0) {
      return { complete: false, values: [] };
    }
    const values = new Set();
    let capped = false;
    for (const prefix of left.values) {
      for (const suffix of right.values) {
        if (values.size >= 32) {
          capped = true;
          break;
        }
        values.add(`${prefix}${suffix}`);
      }
      if (capped) break;
    }
    return { complete: left.complete && right.complete && !capped, values: [...values] };
  }

  function staticStringState(node, seen = new Set()) {
    if (node === true || node === false) return { complete: true, values: [String(node)] };
    if (!node || seen.has(node)) return { complete: false, values: [] };
    const nextSeen = new Set(seen).add(node);
    const expression = unwrapExpression(node);

    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
      return { complete: true, values: [expression.text] };
    }
    if (ts.isTemplateExpression(expression)) {
      let current = { complete: true, values: [expression.head.text] };
      for (const span of expression.templateSpans) {
        current = concatStringStates(current, staticStringState(span.expression, nextSeen));
        current = concatStringStates(current, { complete: true, values: [span.literal.text] });
      }
      return current;
    }
    if (
      expression.kind === ts.SyntaxKind.TrueKeyword ||
      expression.kind === ts.SyntaxKind.FalseKeyword ||
      expression.kind === ts.SyntaxKind.NullKeyword
    ) {
      return {
        complete: true,
        values: [
          expression.kind === ts.SyntaxKind.NullKeyword ? "null" : expression.getText(sourceFile),
        ],
      };
    }
    if (ts.isIdentifier(expression)) {
      const declaration = resolveVariable(expression);
      if (declaration?.initializer) {
        return staticStringState(declaration.initializer, nextSeen);
      }
      const inherited = frameProperty(expression);
      if (inherited.found) return staticStringState(inherited.value, nextSeen);
      return expression.text === "undefined"
        ? { complete: true, values: ["undefined"] }
        : { complete: false, values: [] };
    }
    if (ts.isConditionalExpression(expression)) {
      return mergeStringStates([
        staticStringState(expression.whenTrue, nextSeen),
        staticStringState(expression.whenFalse, nextSeen),
      ]);
    }
    if (ts.isBinaryExpression(expression)) {
      const operator = expression.operatorToken.kind;
      if (operator === ts.SyntaxKind.PlusToken) {
        return concatStringStates(
          staticStringState(expression.left, nextSeen),
          staticStringState(expression.right, nextSeen),
        );
      }
      if (
        operator === ts.SyntaxKind.BarBarToken ||
        operator === ts.SyntaxKind.QuestionQuestionToken ||
        operator === ts.SyntaxKind.AmpersandAmpersandToken
      ) {
        return mergeStringStates([
          staticStringState(expression.left, nextSeen),
          staticStringState(expression.right, nextSeen),
        ]);
      }
      return { complete: false, values: [] };
    }
    if (ts.isPropertyAccessExpression(expression) || ts.isElementAccessExpression(expression)) {
      const property = resolvePropertyExpression(expression, nextSeen);
      return property ? staticStringState(property, nextSeen) : { complete: false, values: [] };
    }
    return { complete: false, values: [] };
  }

  function addDiagnostic(category, node, detail) {
    const position = node.getStart(sourceFile);
    const key = `${category}:${position}`;
    if (diagnosticKeys.has(key)) return;
    diagnosticKeys.add(key);
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(position);
    const displayLine = line + 1;
    const column = character + 1;
    diagnostics.push({
      category,
      file: normalizedFile,
      line: displayLine,
      column,
      message: `${normalizedFile}:${displayLine}:${column}: ${detail}`,
    });
  }

  function inspectText(node, value) {
    const match = forbiddenUiTermPattern.exec(value);
    if (!match) return;
    addDiagnostic(
      "ui-jargon",
      node,
      `visible UI text must not expose the internal unit "${match[0]}"; use clear business terminology instead.`,
    );
  }

  function inspectVisibleExpression(root) {
    const seen = new Set();
    const frames = [];

    function parameterArgument(identifier) {
      const owner = enclosingFunction(identifier);
      if (!owner?.parameters) return null;
      const parameterIndex = owner.parameters.findIndex(
        (parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === identifier.text,
      );
      if (parameterIndex < 0) return null;
      const parameter = owner.parameters[parameterIndex];
      for (let index = frames.length - 1; index >= 0; index -= 1) {
        const frame = frames[index];
        if (frame.functionNode !== owner) continue;
        return frame.arguments[parameterIndex] ?? parameter?.initializer ?? null;
      }
      return null;
    }

    function inspectFunction(functionNode, args) {
      if (!functionNode.body) return;
      frames.push({ functionNode, arguments: args });
      try {
        if (!ts.isBlock(functionNode.body)) {
          inspectExpression(functionNode.body);
          return;
        }
        function inspectReturns(node) {
          if (node !== functionNode.body && isFunctionLike(node)) return;
          if (ts.isReturnStatement(node) && node.expression) inspectExpression(node.expression);
          ts.forEachChild(node, inspectReturns);
        }
        inspectReturns(functionNode.body);
      } finally {
        frames.pop();
      }
    }

    function inspectExpression(node) {
      if (!node || seen.has(node)) return;
      seen.add(node);
      const expression = unwrapExpression(node);

      if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
        inspectText(expression, expression.text);
        return;
      }
      if (ts.isTemplateExpression(expression)) {
        inspectText(expression.head, expression.head.text);
        for (const span of expression.templateSpans) {
          inspectExpression(span.expression);
          inspectText(span.literal, span.literal.text);
        }
        return;
      }
      if (ts.isIdentifier(expression)) {
        const argument = parameterArgument(expression);
        if (argument) inspectExpression(argument);
        const declaration = resolveVariable(expression);
        if (declaration?.initializer) inspectExpression(declaration.initializer);
        const inherited = frameProperty(expression);
        if (inherited.found && inherited.value && typeof inherited.value !== "boolean") {
          inspectExpression(inherited.value);
        }
        return;
      }
      if (ts.isPropertyAccessExpression(expression) || ts.isElementAccessExpression(expression)) {
        const property = resolvePropertyExpression(expression, seen);
        if (property) inspectExpression(property);
        return;
      }
      if (ts.isConditionalExpression(expression)) {
        inspectExpression(expression.whenTrue);
        inspectExpression(expression.whenFalse);
        return;
      }
      if (ts.isBinaryExpression(expression)) {
        inspectExpression(expression.left);
        inspectExpression(expression.right);
        return;
      }
      if (ts.isArrayLiteralExpression(expression)) {
        for (const element of expression.elements) inspectExpression(element);
        return;
      }
      if (ts.isAwaitExpression(expression)) {
        inspectExpression(expression.expression);
        return;
      }
      if (ts.isCallExpression(expression)) {
        const functionNode = resolveLocalFunction(expression.expression);
        if (functionNode) inspectFunction(functionNode, expression.arguments);
      }
    }

    inspectExpression(root);
  }

  function emptyEffectiveProperties() {
    return { values: new Map(), unknownSpreadOrder: -1, nextOrder: 0 };
  }

  function setEffectiveProperty(effective, name, value, node) {
    effective.values.set(name, { value, node, order: effective.nextOrder });
    effective.nextOrder += 1;
  }

  function mergeObjectProperties(effective, object, seen = new Set()) {
    if (seen.has(object)) {
      effective.unknownSpreadOrder = effective.nextOrder;
      effective.nextOrder += 1;
      return;
    }
    const nextSeen = new Set(seen).add(object);
    for (const property of object.properties) {
      if (ts.isPropertyAssignment(property)) {
        const name = propertyName(property.name);
        if (name !== null) setEffectiveProperty(effective, name, property.initializer, property);
      } else if (ts.isShorthandPropertyAssignment(property)) {
        setEffectiveProperty(effective, property.name.text, property.name, property);
      } else if (ts.isMethodDeclaration(property)) {
        const name = propertyName(property.name);
        if (name !== null) setEffectiveProperty(effective, name, property, property);
      } else if (ts.isSpreadAssignment(property)) {
        const spreadExpression = unwrapExpression(property.expression);
        const frameMap = ts.isIdentifier(spreadExpression)
          ? frameObjectMap(spreadExpression)
          : null;
        if (frameMap) {
          for (const [key, entry] of frameMap.entries()) {
            setEffectiveProperty(effective, key, entry.value, entry.node);
          }
          continue;
        }
        const spread = resolveObjectLiteral(property.expression, nextSeen);
        if (spread) {
          mergeObjectProperties(effective, spread, nextSeen);
        } else {
          effective.unknownSpreadOrder = effective.nextOrder;
          effective.nextOrder += 1;
        }
      }
    }
  }

  function jsxAttributeValue(attribute) {
    if (!attribute.initializer) return true;
    if (ts.isStringLiteral(attribute.initializer)) return attribute.initializer;
    if (ts.isJsxExpression(attribute.initializer)) return attribute.initializer.expression ?? null;
    return null;
  }

  function effectiveJsxProperties(openingElement) {
    const effective = emptyEffectiveProperties();
    for (const property of openingElement.attributes.properties) {
      if (ts.isJsxAttribute(property)) {
        setEffectiveProperty(
          effective,
          property.name.getText(sourceFile),
          jsxAttributeValue(property),
          property,
        );
      } else {
        const spreadExpression = unwrapExpression(property.expression);
        const frameMap = ts.isIdentifier(spreadExpression)
          ? frameObjectMap(spreadExpression)
          : null;
        if (frameMap) {
          for (const [key, entry] of frameMap.entries()) {
            setEffectiveProperty(effective, key, entry.value, entry.node);
          }
          continue;
        }
        const spread = resolveObjectLiteral(property.expression);
        if (spread) {
          mergeObjectProperties(effective, spread);
        } else {
          effective.unknownSpreadOrder = effective.nextOrder;
          effective.nextOrder += 1;
        }
      }
    }
    return effective;
  }

  function effectiveObjectProperties(object) {
    const effective = emptyEffectiveProperties();
    mergeObjectProperties(effective, object);
    return effective;
  }

  function isOverriddenByUnknownSpread(effective, property) {
    return Boolean(property && effective.unknownSpreadOrder > property.order);
  }

  function definitelyTrue(effective, name) {
    const property = effective.values.get(name);
    if (!property || isOverriddenByUnknownSpread(effective, property)) return false;
    const state = staticStringState(property.value);
    return (
      state.complete && state.values.length > 0 && state.values.every((value) => value === "true")
    );
  }

  function analyzeHandler(root) {
    const result = {
      beforeInputGuard: false,
      hasConditional: false,
      hasLogicalAnd: false,
      hasReturn: false,
      keyboardGuard: false,
      numericValidation: false,
      preventDefault: false,
      sanitizes: false,
    };
    const seenValues = new Set();
    const seenFunctions = new Set();

    function resolveHandler(node) {
      if (!node || typeof node === "boolean" || seenValues.has(node)) return;
      seenValues.add(node);
      const expression = unwrapExpression(node);

      if (isFunctionLike(expression)) {
        inspectFunction(expression);
        return;
      }
      if (ts.isIdentifier(expression)) {
        if (numericSanitizerNamePattern.test(expression.text)) result.sanitizes = true;
        if (/^rejectInvalid(?:Complete)?Key$/.test(expression.text)) result.keyboardGuard = true;
        if (expression.text === "rejectInvalidBeforeInput") result.beforeInputGuard = true;

        const declaration = resolveVariable(expression);
        if (declaration?.initializer) resolveHandler(declaration.initializer);
        const inherited = frameProperty(expression);
        if (inherited.found) resolveHandler(inherited.value);
        const functionDeclaration = resolveFunctionDeclaration(expression);
        if (functionDeclaration) inspectFunction(functionDeclaration);
        return;
      }
      if (ts.isPropertyAccessExpression(expression) || ts.isElementAccessExpression(expression)) {
        const property = resolvePropertyExpression(expression, seenValues);
        if (property) resolveHandler(property);
      }
    }

    function inspectFunction(functionNode) {
      if (!functionNode.body || seenFunctions.has(functionNode)) return;
      seenFunctions.add(functionNode);

      function inspectBody(node, functionDepth) {
        if (ts.isReturnStatement(node)) result.hasReturn = true;
        if (ts.isConditionalExpression(node) || ts.isIfStatement(node))
          result.hasConditional = true;
        if (
          ts.isBinaryExpression(node) &&
          node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
        ) {
          result.hasLogicalAnd = true;
        }

        if (ts.isCallExpression(node)) {
          const name = callName(node.expression);
          if (functionDepth === 0 && name === "preventDefault") result.preventDefault = true;
          if (functionDepth === 0 && name && /^rejectInvalid(?:Complete)?Key$/.test(name)) {
            result.keyboardGuard = true;
          }
          if (functionDepth === 0 && name === "rejectInvalidBeforeInput") {
            result.beforeInputGuard = true;
          }
          if (name && numericSanitizerNamePattern.test(name)) result.sanitizes = true;

          const [firstArgument] = node.arguments;
          if (
            name &&
            /^replace(?:All)?$/.test(name) &&
            firstArgument &&
            ts.isRegularExpressionLiteral(firstArgument) &&
            nonDigitReplacementPattern.test(firstArgument.text)
          ) {
            result.sanitizes = true;
          }
          if (
            name === "test" &&
            ts.isPropertyAccessExpression(node.expression) &&
            ts.isRegularExpressionLiteral(node.expression.expression) &&
            numericValidationPattern.test(node.expression.expression.text)
          ) {
            result.numericValidation = true;
          }

          const localFunction = resolveLocalFunction(node.expression);
          if (localFunction) inspectFunction(localFunction);
        }

        ts.forEachChild(node, (child) => {
          inspectBody(child, functionDepth + (isFunctionLike(child) ? 1 : 0));
        });
      }

      inspectBody(functionNode.body, 0);
    }

    resolveHandler(root);
    return result;
  }

  function inspectNumericContract(effective, fallbackNode) {
    const inputMode = effective.values.get("inputMode");
    const type = effective.values.get("type");
    const inputModeState = inputMode ? staticStringState(inputMode.value) : null;
    const typeState = type ? staticStringState(type.value) : null;
    const hasNumericMode = Boolean(
      inputModeState?.values.some((value) => numericModes.has(value.trim().toLowerCase())),
    );
    const hasNativeNumber = Boolean(
      typeState?.values.some((value) => value.trim().toLowerCase() === "number"),
    );
    if (!hasNumericMode && !hasNativeNumber) return;
    if (definitelyTrue(effective, "readOnly") || definitelyTrue(effective, "disabled")) return;

    const failures = [];
    const safeTypeValues = new Set(["null", "text", "undefined"]);
    const safeType = type
      ? !isOverriddenByUnknownSpread(effective, type) &&
        typeState?.complete &&
        typeState.values.length > 0 &&
        typeState.values.every((value) => safeTypeValues.has(value.trim().toLowerCase()))
      : effective.unknownSpreadOrder < 0;
    if (!safeType) failures.push('safe type="text"');

    const handlerRequirements = [
      {
        name: "onChange",
        label: "onChange sanitization or blocking",
        valid: (handler) =>
          handler.sanitizes ||
          (handler.numericValidation &&
            (handler.hasReturn || handler.hasConditional || handler.hasLogicalAnd)),
      },
      {
        name: "onKeyDown",
        label: "onKeyDown defense",
        valid: (handler) => handler.preventDefault || handler.keyboardGuard,
      },
      {
        name: "onBeforeInput",
        label: "onBeforeInput defense",
        valid: (handler) => handler.preventDefault || handler.beforeInputGuard,
      },
      {
        name: "onPaste",
        label: "onPaste defense",
        valid: (handler) => handler.preventDefault,
      },
      {
        name: "onDrop",
        label: "onDrop defense",
        valid: (handler) => handler.preventDefault,
      },
    ];

    for (const requirement of handlerRequirements) {
      const property = effective.values.get(requirement.name);
      if (!property || isOverriddenByUnknownSpread(effective, property)) {
        failures.push(requirement.label);
        continue;
      }
      const handler = analyzeHandler(property.value);
      if (!requirement.valid(handler)) failures.push(requirement.label);
    }

    if (failures.length === 0) return;
    const candidateNode = inputMode?.node ?? type?.node ?? fallbackNode;
    const diagnosticNode = containsNode(fallbackNode, candidateNode) ? candidateNode : fallbackNode;
    addDiagnostic(
      "numeric-input",
      diagnosticNode,
      `numeric input requires a complete defensive contract; missing or unverifiable: ${failures.join(", ")}.`,
    );
  }

  function isInputDescriptor(object) {
    return object.properties.some((property) => {
      if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) {
        return false;
      }
      const name = propertyName(property.name);
      return name !== null && inputDescriptorProperties.has(name);
    });
  }

  function componentFrame(functionNode, openingElement) {
    const [parameter] = functionNode.parameters;
    if (!parameter) return null;
    const caller = effectiveJsxProperties(openingElement);
    const frame = { functionNode, values: new Map(), objects: new Map() };

    if (ts.isIdentifier(parameter.name)) {
      frame.objects.set(parameter.name.text, caller.values);
      return frame;
    }
    if (!ts.isObjectBindingPattern(parameter.name)) return null;

    const destructured = new Set();
    let restName = null;
    for (const element of parameter.name.elements) {
      if (!ts.isBindingElement(element)) continue;
      if (element.dotDotDotToken && ts.isIdentifier(element.name)) {
        restName = element.name.text;
        continue;
      }
      if (!ts.isIdentifier(element.name)) continue;
      const requestedName = element.propertyName
        ? propertyName(element.propertyName)
        : element.name.text;
      if (requestedName === null) continue;
      destructured.add(requestedName);
      const inherited = caller.values.get(requestedName);
      frame.values.set(
        element.name.text,
        inherited ? inherited.value : (element.initializer ?? null),
      );
    }
    if (restName) {
      const restValues = new Map();
      for (const [key, entry] of caller.values.entries()) {
        if (!destructured.has(key)) restValues.set(key, entry);
      }
      frame.objects.set(restName, restValues);
    }
    return frame;
  }

  function inspectLocalComponent(openingElement) {
    if (!ts.isIdentifier(openingElement.tagName)) return;
    const functionNode = resolveLocalFunction(openingElement.tagName);
    if (!functionNode?.body || componentStack.has(functionNode)) return;
    const frame = componentFrame(functionNode, openingElement);
    if (!frame) return;

    jsxFrames.push(frame);
    componentStack.add(functionNode);
    try {
      inspectNode(functionNode.body);
    } finally {
      componentStack.delete(functionNode);
      jsxFrames.pop();
    }
  }

  function inspectNode(node) {
    if (ts.isJsxText(node)) inspectText(node, node.getText(sourceFile));

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (inputTagName(node.tagName.getText(sourceFile))) {
        inspectNumericContract(effectiveJsxProperties(node), node);
      } else {
        inspectLocalComponent(node);
      }
    }

    if (ts.isObjectLiteralExpression(node) && isInputDescriptor(node)) {
      inspectNumericContract(effectiveObjectProperties(node), node);
    }

    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(sourceFile);
      if (isUiCopyProperty(name) && node.initializer) {
        inspectVisibleExpression(node.initializer);
      }
    }

    if (
      ts.isJsxExpression(node) &&
      node.expression &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    ) {
      inspectVisibleExpression(node.expression);
    }

    if (ts.isPropertyAssignment(node)) {
      const name = propertyName(node.name);
      if (name !== null && isUiCopyProperty(name)) inspectVisibleExpression(node.initializer);
    }

    if (ts.isShorthandPropertyAssignment(node) && isUiCopyProperty(node.name.text)) {
      inspectVisibleExpression(node.name);
    }

    ts.forEachChild(node, inspectNode);
  }

  inspectNode(sourceFile);
  return diagnostics.sort(compareDiagnostics);
}

export function createUxPokaYokeVirtualHost(files, { root = "/virtual" } = {}) {
  const copies = new Map();
  for (const [file, text] of Object.entries(files)) copies.set(slash(file), text);
  return {
    root,
    listFiles() {
      return [...copies.keys()].sort();
    },
    readFile(file) {
      const normalized = slash(file);
      if (!copies.has(normalized)) throw new Error(`Virtual file not found: ${normalized}`);
      return copies.get(normalized);
    },
  };
}

export function auditUxPokaYoke(host) {
  const files = host.listFiles().map(slash).filter(isUxPokaYokeSource).sort();
  const diagnostics = [];
  for (const file of files) {
    diagnostics.push(...analyzeUxPokaYokeSource(file, host.readFile(file)));
  }
  return {
    diagnostics: diagnostics.sort(compareDiagnostics),
    stats: { files: files.length },
  };
}
