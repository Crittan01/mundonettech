export interface CityZone {
  readonly code: string;
  readonly name: string;
  readonly postalPrefix: string;
  readonly defaultPostalCode: string;
}

export interface CityZoneCatalog {
  readonly municipalityCode: string;
  readonly cityName: string;
  readonly zoneLabel: string;
  readonly zones: readonly CityZone[];
}

const COLOMBIAN_CITY_ZONES: readonly CityZoneCatalog[] = [
  {
    municipalityCode: "11001",
    cityName: "Bogotá, D.C.",
    zoneLabel: "Localidad",
    zones: [
      { code: "usaquen", name: "Usaquén", postalPrefix: "1101", defaultPostalCode: "110111" },
      { code: "chapinero", name: "Chapinero", postalPrefix: "1102", defaultPostalCode: "110211" },
      { code: "santa-fe", name: "Santa Fe", postalPrefix: "1103", defaultPostalCode: "110311" },
      {
        code: "san-cristobal",
        name: "San Cristóbal",
        postalPrefix: "1104",
        defaultPostalCode: "110411",
      },
      { code: "usme", name: "Usme", postalPrefix: "1105", defaultPostalCode: "110511" },
      { code: "tunjuelito", name: "Tunjuelito", postalPrefix: "1106", defaultPostalCode: "110611" },
      { code: "bosa", name: "Bosa", postalPrefix: "1107", defaultPostalCode: "110711" },
      { code: "kennedy", name: "Kennedy", postalPrefix: "1108", defaultPostalCode: "110811" },
      { code: "fontibon", name: "Fontibón", postalPrefix: "1109", defaultPostalCode: "110911" },
      { code: "engativa", name: "Engativá", postalPrefix: "1110", defaultPostalCode: "111011" },
      { code: "suba", name: "Suba", postalPrefix: "1111", defaultPostalCode: "111111" },
      {
        code: "barrios-unidos",
        name: "Barrios Unidos",
        postalPrefix: "1112",
        defaultPostalCode: "111211",
      },
      {
        code: "teusaquillo",
        name: "Teusaquillo",
        postalPrefix: "1113",
        defaultPostalCode: "111311",
      },
      {
        code: "los-martires",
        name: "Los Mártires",
        postalPrefix: "1114",
        defaultPostalCode: "111411",
      },
      {
        code: "antonio-narino",
        name: "Antonio Nariño",
        postalPrefix: "1115",
        defaultPostalCode: "111511",
      },
      {
        code: "puente-aranda",
        name: "Puente Aranda",
        postalPrefix: "1116",
        defaultPostalCode: "111611",
      },
      {
        code: "la-candelaria",
        name: "La Candelaria",
        postalPrefix: "1117",
        defaultPostalCode: "111711",
      },
      {
        code: "rafael-uribe-uribe",
        name: "Rafael Uribe Uribe",
        postalPrefix: "1118",
        defaultPostalCode: "111811",
      },
      {
        code: "ciudad-bolivar",
        name: "Ciudad Bolívar",
        postalPrefix: "1119",
        defaultPostalCode: "111911",
      },
      { code: "sumapaz", name: "Sumapaz", postalPrefix: "1120", defaultPostalCode: "112011" },
    ],
  },
];

const zonesByMunicipality = new Map<string, CityZoneCatalog>(
  COLOMBIAN_CITY_ZONES.map((entry) => [entry.municipalityCode, entry]),
);

const bogotaZonesByPostalPrefix = new Map<string, CityZone>(
  (zonesByMunicipality.get("11001")?.zones ?? []).map((zone) => [zone.postalPrefix, zone]),
);

export function getAllCityZoneCatalogs(): readonly CityZoneCatalog[] {
  return COLOMBIAN_CITY_ZONES;
}

export function getCityZoneCatalog(
  municipalityCode: string | null | undefined,
): CityZoneCatalog | null {
  if (!municipalityCode) return null;
  return zonesByMunicipality.get(municipalityCode.trim()) ?? null;
}

export function getCityZone(
  municipalityCode: string | null | undefined,
  localityCode: string | null | undefined,
): CityZone | null {
  if (!localityCode) return null;
  const catalog = getCityZoneCatalog(municipalityCode);
  if (!catalog) return null;
  const normalized = localityCode.trim().toLowerCase();
  return catalog.zones.find((zone) => zone.code === normalized) ?? null;
}

/**
 * Primary urban MinTIC postal codes (6 digits) indexed by 5-digit DANE municipality code.
 */
const MUNICIPALITY_POSTAL_CODES: Readonly<Record<string, string>> = {
  "11001": "110111", // Bogotá, D.C.
  "05001": "050001", // Medellín
  "05088": "051050", // Bello
  "05266": "055420", // Envigado
  "05360": "055410", // Itagüí
  "05631": "055450", // Sabaneta
  "05380": "055460", // La Estrella
  "05212": "051050", // Copacabana
  "05308": "051030", // Girardota
  "05079": "051030", // Barbosa
  "05129": "055410", // Caldas
  "05615": "054040", // Rionegro
  "05440": "054020", // Marinilla
  "05045": "057840", // Apartadó
  "05837": "057860", // Turbo
  "05154": "052410", // Caucasia
  "08001": "080001", // Barranquilla
  "08758": "083002", // Soledad
  "08296": "082001", // Malambo
  "08433": "083020", // Puerto Colombia
  "08137": "084040", // Galapa
  "13001": "130001", // Cartagena de Indias
  "13433": "131040", // Magangué
  "13836": "131001", // Turbaco
  "15001": "150001", // Tunja
  "15238": "150461", // Duitama
  "15759": "152210", // Sogamoso
  "15176": "154640", // Chiquinquirá
  "17001": "170001", // Manizales
  "17873": "176001", // Villamaría
  "17380": "175031", // La Dorada
  "18001": "180001", // Florencia
  "19001": "190001", // Popayán
  "19698": "191030", // Santander de Quilichao
  "20001": "200001", // Valledupar
  "20011": "205010", // Aguachica
  "23001": "230001", // Montería
  "23162": "232050", // Cereté
  "23417": "231020", // Lorica
  "25175": "250001", // Chía
  "25126": "250240", // Cajicá
  "25214": "250010", // Cota
  "25286": "250020", // Funza
  "25290": "252211", // Fusagasugá
  "25307": "252431", // Girardot
  "25377": "251201", // La Calera
  "25430": "250030", // Madrid
  "25473": "250040", // Mosquera
  "25754": "250051", // Soacha
  "25758": "250220", // Sopó
  "25785": "250230", // Tabio
  "25799": "250201", // Tenjo
  "25817": "251010", // Tocancipá
  "25899": "250251", // Zipaquirá
  "25269": "253051", // Facatativá
  "27001": "270001", // Quibdó
  "41001": "410001", // Neiva
  "41551": "417030", // Pitalito
  "44001": "440001", // Riohacha
  "44430": "442001", // Maicao
  "47001": "470001", // Santa Marta
  "47189": "478001", // Ciénaga
  "50001": "500001", // Villavicencio
  "50006": "507001", // Acacías
  "52001": "520001", // Pasto
  "52356": "524060", // Ipiales
  "52835": "528501", // Tumaco
  "54001": "540001", // San José de Cúcuta
  "54405": "541010", // Los Patios
  "54874": "541070", // Villa del Rosario
  "54498": "546551", // Ocaña
  "63001": "630001", // Armenia
  "63130": "632001", // Calarcá
  "66001": "660001", // Pereira
  "66170": "661001", // Dosquebradas
  "66682": "661020", // Santa Rosa de Cabal
  "68001": "680001", // Bucaramanga
  "68276": "681001", // Floridablanca
  "68307": "687541", // Girón
  "68547": "681011", // Piedecuesta
  "68081": "687031", // Barrancabermeja
  "68679": "684031", // San Gil
  "70001": "700001", // Sincelejo
  "73001": "730001", // Ibagué
  "73268": "733520", // Espinal
  "76001": "760001", // Santiago de Cali
  "76520": "763531", // Palmira
  "76364": "760501", // Jamundí
  "76892": "760502", // Yumbo
  "76109": "764501", // Buenaventura
  "76111": "763041", // Guadalajara de Buga
  "76834": "763021", // Tuluá
  "76147": "762021", // Cartago
  "81001": "810001", // Arauca
  "85001": "850001", // Yopal
  "86001": "860001", // Mocoa
  "88001": "880001", // San Andrés
  "91001": "910001", // Leticia
  "94001": "940001", // Inírida
  "95001": "950001", // San José del Guaviare
  "97001": "970001", // Mitú
  "99001": "990001", // Puerto Carreño
};

export const TOP_COLOMBIAN_MUNICIPALITY_CODES: readonly string[] = [
  "11001", // Bogotá, D.C.
  "05001", // Medellín
  "76001", // Santiago de Cali
  "08001", // Barranquilla
  "13001", // Cartagena de Indias
  "68001", // Bucaramanga
  "66001", // Pereira
  "47001", // Santa Marta
  "17001", // Manizales
  "54001", // San José de Cúcuta
  "73001", // Ibagué
  "50001", // Villavicencio
  "63001", // Armenia
  "52001", // Pasto
  "23001", // Montería
  "41001", // Neiva
  "20001", // Valledupar
  "19001", // Popayán
  "15001", // Tunja
  "25754", // Soacha
  "25175", // Chía
  "05266", // Envigado
  "05360", // Itagüí
  "05088", // Bello
  "68276", // Floridablanca
  "76520", // Palmira
];

export function defaultPostalCodeForMunicipality(
  municipalityCode: string | null | undefined,
  localityCode?: string | null | undefined,
): string | null {
  if (!municipalityCode) return null;
  const zone = getCityZone(municipalityCode, localityCode);
  if (zone) return zone.defaultPostalCode;
  const code = municipalityCode.trim();
  if (Object.hasOwn(MUNICIPALITY_POSTAL_CODES, code)) {
    return MUNICIPALITY_POSTAL_CODES[code] ?? null;
  }
  return null;
}

function normalizeLookupText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function inferBogotaLocalityFromPostalCode(postalCode: string): CityZone | null {
  const digits = postalCode.replace(/\D/g, "");
  if (digits.length < 4 || !digits.startsWith("11")) return null;
  return bogotaZonesByPostalPrefix.get(digits.slice(0, 4)) ?? null;
}

const bogotaNeighborhoodToLocality: Readonly<Record<string, string>> = {
  usaquen: "usaquen",
  cedritos: "usaquen",
  "santa barbara": "usaquen",
  "santa barbara occidental": "usaquen",
  "santa barbara central": "usaquen",
  "santa barbara alta": "usaquen",
  "la carolina": "usaquen",
  "bella suiza": "usaquen",
  "santa ana": "usaquen",
  "country club": "usaquen",
  contador: "usaquen",
  "la calleja": "usaquen",
  toberin: "usaquen",
  orquideas: "usaquen",
  verbenal: "usaquen",
  "san cristobal norte": "usaquen",
  "santa teresa": "usaquen",
  "bosque pino": "usaquen",
  barrancas: "usaquen",
  multicentro: "usaquen",
  chapinero: "chapinero",
  "chapinero alto": "chapinero",
  "chapinero central": "chapinero",
  chico: "chapinero",
  "chico norte": "chapinero",
  "chico reservado": "chapinero",
  "el chico": "chapinero",
  "el nogal": "chapinero",
  nogal: "chapinero",
  rosales: "chapinero",
  "los rosales": "chapinero",
  "la cabrera": "chapinero",
  cabrera: "chapinero",
  "el retiro": "chapinero",
  virrey: "chapinero",
  "el virrey": "chapinero",
  "quinta camacho": "chapinero",
  "pardo rubio": "chapinero",
  marly: "chapinero",
  "santa fe": "santa-fe",
  "centro internacional": "santa-fe",
  "las nieves": "santa-fe",
  "la macarena": "santa-fe",
  macarena: "santa-fe",
  "san diego": "santa-fe",
  "bosque izquierdo": "santa-fe",
  "la perseverancia": "santa-fe",
  veracruz: "santa-fe",
  "san cristobal": "san-cristobal",
  "veinte de julio": "san-cristobal",
  "20 de julio": "san-cristobal",
  sosiego: "san-cristobal",
  "san blas": "san-cristobal",
  "la victoria": "san-cristobal",
  usme: "usme",
  "santa librada": "usme",
  "la aurora": "usme",
  "danubio azul": "usme",
  tunjuelito: "tunjuelito",
  venecia: "tunjuelito",
  "san carlos": "tunjuelito",
  "el tunal": "tunjuelito",
  tunal: "tunjuelito",
  fatima: "tunjuelito",
  bosa: "bosa",
  "bosa central": "bosa",
  "bosa laureles": "bosa",
  "bosa el recreo": "bosa",
  "el recreo": "bosa",
  "el porvenir": "bosa",
  "ciudad verde": "bosa",
  kennedy: "kennedy",
  castilla: "kennedy",
  tintal: "kennedy",
  "el tintal": "kennedy",
  "ciudad kennedy": "kennedy",
  mandalay: "kennedy",
  marsella: "kennedy",
  techo: "kennedy",
  "plaza de las americas": "kennedy",
  "patio bonito": "kennedy",
  timiza: "kennedy",
  carvajal: "kennedy",
  banderas: "kennedy",
  alsacia: "kennedy",
  "villa alsacia": "kennedy",
  fontibon: "fontibon",
  modelia: "fontibon",
  hayuelos: "fontibon",
  "ciudad salitre": "fontibon",
  "salitre occidental": "fontibon",
  "ciudad salitre occidental": "fontibon",
  capellania: "fontibon",
  "zona franca": "fontibon",
  "la felicidad": "fontibon",
  "san jose de bavaria": "suba",
  engativa: "engativa",
  normandia: "engativa",
  alamos: "engativa",
  "alamos norte": "engativa",
  "villa luz": "engativa",
  "minuto de dios": "engativa",
  "ciudadela colsubsidio": "engativa",
  "garces navas": "engativa",
  "bosque popular": "engativa",
  "santa cecilia": "engativa",
  quirigua: "engativa",
  bochica: "engativa",
  ferias: "engativa",
  "las ferias": "engativa",
  "la estrada": "engativa",
  suba: "suba",
  "colina campestre": "suba",
  "la colina": "suba",
  colina: "suba",
  mazuren: "suba",
  niza: "suba",
  "prado veraniego": "suba",
  prado: "suba",
  "ciudad jardin norte": "suba",
  pontevedra: "suba",
  pasadena: "suba",
  alhambra: "suba",
  "la alhambra": "suba",
  mirandela: "suba",
  "nueva zelandia": "suba",
  cantalejo: "suba",
  "casa blanca": "suba",
  gratamira: "suba",
  tibet: "suba",
  rincon: "suba",
  subazar: "suba",
  "portales del norte": "suba",
  "barrios unidos": "barrios-unidos",
  "siete de agosto": "barrios-unidos",
  "7 de agosto": "barrios-unidos",
  "la castellana": "barrios-unidos",
  castellana: "barrios-unidos",
  "rio negro": "barrios-unidos",
  "polo club": "barrios-unidos",
  "el polo": "barrios-unidos",
  "san felipe": "barrios-unidos",
  alcazares: "barrios-unidos",
  "doce de octubre": "barrios-unidos",
  "12 de octubre": "barrios-unidos",
  "modelo norte": "barrios-unidos",
  "jorge eliecer gaitan": "barrios-unidos",
  teusaquillo: "teusaquillo",
  galerias: "teusaquillo",
  "nicolas de federman": "teusaquillo",
  federman: "teusaquillo",
  "ciudad salitre oriental": "teusaquillo",
  "salitre greco": "teusaquillo",
  salitre: "teusaquillo",
  "quinta paredes": "teusaquillo",
  "la soledad": "teusaquillo",
  "park way": "teusaquillo",
  "san luis": "teusaquillo",
  campin: "teusaquillo",
  "el campin": "teusaquillo",
  "pablo vi": "teusaquillo",
  "la esmeralda": "teusaquillo",
  "rafael nunez": "teusaquillo",
  "los martires": "los-martires",
  martires: "los-martires",
  ricaurte: "los-martires",
  "santa isabel": "los-martires",
  palanquero: "los-martires",
  "la sabana": "los-martires",
  "eduardo santos": "los-martires",
  "antonio narino": "antonio-narino",
  restrepo: "antonio-narino",
  "ciudad jardin sur": "antonio-narino",
  "ciudad berna": "antonio-narino",
  policarpa: "antonio-narino",
  "puente aranda": "puente-aranda",
  "ciudad montes": "puente-aranda",
  "galerias sur": "puente-aranda",
  "santa matilde": "puente-aranda",
  "la pradera": "puente-aranda",
  "san rafael": "puente-aranda",
  muzu: "puente-aranda",
  "salazar gomez": "puente-aranda",
  veraguas: "puente-aranda",
  "la candelaria": "la-candelaria",
  candelaria: "la-candelaria",
  egipto: "la-candelaria",
  "la concordia": "la-candelaria",
  "las aguas": "la-candelaria",
  "rafael uribe uribe": "rafael-uribe-uribe",
  "rafael uribe": "rafael-uribe-uribe",
  quiroga: "rafael-uribe-uribe",
  olaya: "rafael-uribe-uribe",
  "marco fidel suarez": "rafael-uribe-uribe",
  "san jose sur": "rafael-uribe-uribe",
  "ciudad bolivar": "ciudad-bolivar",
  "el ensueño": "ciudad-bolivar",
  "el ensueno": "ciudad-bolivar",
  madelen: "ciudad-bolivar",
  madelena: "ciudad-bolivar",
  perdomo: "ciudad-bolivar",
  "candelaria la nueva": "ciudad-bolivar",
  meissen: "ciudad-bolivar",
  sumapaz: "sumapaz",
};

export function inferBogotaLocalityFromNeighborhood(neighborhood: string): CityZone | null {
  const normalized = normalizeLookupText(neighborhood);
  if (normalized.length < 3) return null;
  if (Object.hasOwn(bogotaNeighborhoodToLocality, normalized)) {
    const code = bogotaNeighborhoodToLocality[normalized];
    return getCityZone("11001", code);
  }
  for (const [key, code] of Object.entries(bogotaNeighborhoodToLocality)) {
    if (key.length >= 5 && normalized.includes(key)) {
      return getCityZone("11001", code);
    }
  }
  return null;
}

/**
 * Best-effort local grid heuristic for Bogotá D.C. urban street addresses
 * (e.g. "Calle 140 # 15-20" → Usaquén, "Carrera 7 # 71-21" → Chapinero).
 * Always acts as a non-binding helper that the customer can confirm or override.
 */
export function inferBogotaLocalityFromAddress(input: {
  readonly viaType: string;
  readonly viaNumber: string;
  readonly viaCardinal?: string;
  readonly cruceNumber: string;
  readonly cruceCardinal?: string;
}): CityZone | null {
  const viaNum = Number.parseInt(input.viaNumber.replace(/\D/g, ""), 10);
  const cruceFirst = Number.parseInt(
    (input.cruceNumber.split("-")[0] ?? "").replace(/\D/g, ""),
    10,
  );
  if (!Number.isFinite(viaNum) || !Number.isFinite(cruceFirst)) return null;

  const isCalleLike =
    input.viaType === "Calle" || input.viaType === "Avenida Calle" || input.viaType === "Diagonal";
  const isCarreraLike =
    input.viaType === "Carrera" ||
    input.viaType === "Avenida Carrera" ||
    input.viaType === "Transversal";
  if (!isCalleLike && !isCarreraLike) return null;

  const isViaSur = (input.viaCardinal ?? "").toLowerCase() === "sur";
  const isCruceSur = (input.cruceCardinal ?? "").toLowerCase() === "sur";

  const calle = isCalleLike ? (isViaSur ? -viaNum : viaNum) : isCruceSur ? -cruceFirst : cruceFirst;
  const carrera = isCarreraLike ? viaNum : cruceFirst;

  if (calle >= 100 && calle <= 245) {
    if (carrera >= 1 && carrera <= 45) return getCityZone("11001", "usaquen");
    if (carrera > 45 && carrera <= 160) return getCityZone("11001", "suba");
  }
  if (calle >= 45 && calle < 100) {
    if (carrera >= 1 && carrera <= 22) return getCityZone("11001", "chapinero");
    if (calle >= 63 && carrera > 22 && carrera <= 68) return getCityZone("11001", "barrios-unidos");
    if (calle < 63 && carrera > 22 && carrera <= 68) return getCityZone("11001", "teusaquillo");
    if (carrera > 68 && carrera <= 135) return getCityZone("11001", "engativa");
  }
  if (calle >= 26 && calle < 45) {
    if (carrera >= 1 && carrera <= 14) return getCityZone("11001", "santa-fe");
    if (carrera > 14 && carrera <= 68) return getCityZone("11001", "teusaquillo");
    if (carrera > 68 && carrera <= 135) return getCityZone("11001", "fontibon");
  }
  if (calle >= 13 && calle < 26) {
    if (carrera >= 1 && carrera <= 14) return getCityZone("11001", "santa-fe");
    if (carrera > 14 && carrera <= 30) return getCityZone("11001", "los-martires");
    if (carrera > 30 && carrera <= 68) return getCityZone("11001", "puente-aranda");
    if (carrera > 68 && carrera <= 135) return getCityZone("11001", "fontibon");
  }
  if (calle >= 1 && calle < 13) {
    if (carrera >= 1 && carrera <= 10 && calle >= 7) return getCityZone("11001", "la-candelaria");
    if (carrera > 14 && carrera <= 30) return getCityZone("11001", "los-martires");
    if (carrera > 30 && carrera <= 68) return getCityZone("11001", "puente-aranda");
    if (carrera > 68 && carrera <= 105) return getCityZone("11001", "kennedy");
  }
  if (calle < 0 && calle >= -55) {
    if (carrera >= 68 && carrera <= 105) return getCityZone("11001", "kennedy");
    if (carrera > 105) return getCityZone("11001", "bosa");
    if (carrera >= 10 && carrera <= 30 && calle >= -26) {
      return getCityZone("11001", "antonio-narino");
    }
    if (carrera >= 1 && carrera < 15 && calle >= -45) {
      return getCityZone("11001", "san-cristobal");
    }
  }
  return null;
}

// ─── Structured Colombian Address (Urban + Rural) ───

export const COLOMBIA_VIA_TYPES = [
  "Calle",
  "Carrera",
  "Diagonal",
  "Transversal",
  "Avenida",
  "Avenida Calle",
  "Avenida Carrera",
  "Autopista",
  "Circular",
  "Manzana",
] as const;

export type ColombiaViaType = (typeof COLOMBIA_VIA_TYPES)[number];

export const COLOMBIA_CARDINAL_POINTS = ["", "Norte", "Sur", "Este", "Oeste"] as const;

export const COLOMBIA_DESTINATION_TYPES = [
  "casa",
  "edificio",
  "conjunto_torres",
  "conjunto_casas",
  "oficina",
  "local",
] as const;

export type ColombiaDestinationType = (typeof COLOMBIA_DESTINATION_TYPES)[number];

export type ColombiaDestinationField =
  | "apartment"
  | "tower"
  | "houseNumber"
  | "blockCode"
  | "complexName"
  | "floor"
  | "buildingName"
  | "officeNumber"
  | "companyName"
  | "referencePoint";

export interface DestinationTypeConfig {
  readonly label: string;
  readonly description: string;
  readonly required: readonly ColombiaDestinationField[];
  readonly optional: readonly ColombiaDestinationField[];
}

export const COLOMBIA_DESTINATION_CONFIG: Readonly<
  Record<ColombiaDestinationType, DestinationTypeConfig>
> = {
  casa: {
    label: "Casa",
    description: "Vivienda independiente sobre la vía",
    required: [],
    optional: ["houseNumber", "referencePoint"],
  },
  edificio: {
    label: "Apartamento / Edificio",
    description: "Edificio residencial con apartamentos",
    required: ["apartment"],
    optional: ["buildingName", "floor", "referencePoint"],
  },
  conjunto_torres: {
    label: "Conjunto (Torres)",
    description: "Conjunto cerrado con torres o bloques",
    required: ["tower", "apartment"],
    optional: ["complexName", "referencePoint"],
  },
  conjunto_casas: {
    label: "Conjunto (Casas)",
    description: "Conjunto cerrado de casas",
    required: ["houseNumber"],
    optional: ["blockCode", "complexName", "referencePoint"],
  },
  oficina: {
    label: "Oficina / Empresa",
    description: "Edificio empresarial o centro de negocios",
    required: ["officeNumber"],
    optional: ["companyName", "floor", "buildingName", "referencePoint"],
  },
  local: {
    label: "Local comercial",
    description: "Local en calle o centro comercial",
    required: ["officeNumber"],
    optional: ["companyName", "buildingName", "referencePoint"],
  },
};

export const COLOMBIA_DESTINATION_FIELD_META: Readonly<
  Record<
    ColombiaDestinationField,
    { readonly label: string; readonly placeholder: string; readonly maxLength: number }
  >
> = {
  apartment: { label: "Apartamento", placeholder: "Ej. 401", maxLength: 20 },
  tower: { label: "Torre / Bloque", placeholder: "Ej. Torre B", maxLength: 20 },
  houseNumber: { label: "Casa / Interior", placeholder: "Ej. Casa 12", maxLength: 20 },
  blockCode: { label: "Manzana / Etapa", placeholder: "Ej. Mz 4", maxLength: 20 },
  complexName: {
    label: "Nombre del conjunto",
    placeholder: "Ej. Reserva del Parque",
    maxLength: 80,
  },
  floor: { label: "Piso", placeholder: "Ej. Piso 3", maxLength: 10 },
  buildingName: {
    label: "Edificio / Centro comercial",
    placeholder: "Ej. Edificio Norte",
    maxLength: 80,
  },
  officeNumber: { label: "Oficina / Local", placeholder: "Ej. 302", maxLength: 20 },
  companyName: { label: "Empresa / Comercio", placeholder: "Ej. Tech Solutions", maxLength: 100 },
  referencePoint: {
    label: "Punto de referencia",
    placeholder: "Ej. Portería norte, frente al parque",
    maxLength: 120,
  },
};

const viaNumberPattern = /^\d+[A-Z]{0,3}$/i;
const cruceNumberPattern = /^\d+[A-Z]{0,3}-\d+[A-Z]{0,3}$/i;
const cruceFirstOnlyPattern = /^\d+[A-Z]{0,3}-?$/i;

export function validateViaNumber(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Ingresa el número de la vía (ej. 93, 7A, 100).";
  if (!viaNumberPattern.test(trimmed)) {
    return "La vía inicia con número y puede llevar letras (ej. 93, 7A, 13B).";
  }
  return null;
}

export function validateCruceNumber(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Ingresa el cruce y la placa (ej. 13-24).";
  if (cruceNumberPattern.test(trimmed)) return null;
  if (cruceFirstOnlyPattern.test(trimmed)) {
    return "Falta el número de placa después del guion (ej. 13-24).";
  }
  return "Usa el formato número-placa (ej. 13-24 o 71A-21).";
}

function composeDestinationSuffix(
  input: Partial<Record<ColombiaDestinationField, string>>,
): string | null {
  const parts: string[] = [];
  if (input.apartment?.trim()) parts.push(`Apto ${input.apartment.trim()}`);
  if (input.officeNumber?.trim()) parts.push(`Of./Local ${input.officeNumber.trim()}`);
  if (input.houseNumber?.trim()) parts.push(`Casa ${input.houseNumber.trim()}`);
  if (input.floor?.trim()) parts.push(`Piso ${input.floor.trim()}`);
  if (input.tower?.trim()) parts.push(`Torre ${input.tower.trim()}`);
  if (input.blockCode?.trim()) parts.push(`Mz ${input.blockCode.trim()}`);
  if (input.buildingName?.trim()) parts.push(input.buildingName.trim());
  if (input.complexName?.trim()) parts.push(input.complexName.trim());
  if (input.companyName?.trim()) parts.push(input.companyName.trim());
  const ref = input.referencePoint?.trim();
  let suffix = parts.join(", ");
  if (ref) suffix = suffix ? `${suffix} · Ref: ${ref}` : `Ref: ${ref}`;
  return suffix || null;
}

export function composeStructuredUrbanAddress(input: {
  readonly viaType: ColombiaViaType;
  readonly viaNumber: string;
  readonly viaBis?: boolean;
  readonly viaCardinal?: string;
  readonly cruceNumber: string;
  readonly cruceCardinal?: string;
  readonly destination?: Partial<Record<ColombiaDestinationField, string>>;
}): string {
  const viaNum = input.viaNumber.trim().toUpperCase();
  const cruceNum = input.cruceNumber.trim().toUpperCase();
  if (!viaNum || !cruceNum) return "";
  const viaParts = [input.viaType, viaNum];
  if (input.viaBis) viaParts.push("Bis");
  if (input.viaCardinal?.trim()) viaParts.push(input.viaCardinal.trim());
  const cruceParts = ["#", cruceNum];
  if (input.cruceCardinal?.trim()) cruceParts.push(input.cruceCardinal.trim());
  const base = `${viaParts.join(" ")} ${cruceParts.join(" ")}`;
  const suffix = input.destination ? composeDestinationSuffix(input.destination) : null;
  return (suffix ? `${base} (${suffix})` : base).slice(0, 200);
}

export function composeStructuredRuralAddress(input: {
  readonly vereda: string;
  readonly finca?: string;
  readonly reference: string;
  readonly altPhoneDigits?: string;
}): string {
  const vereda = input.vereda.trim();
  if (!vereda) return "";
  const parts = [`Vereda ${vereda}`];
  if (input.finca?.trim()) parts.push(`Finca ${input.finca.trim()}`);
  if (input.reference.trim()) parts.push(`Ref: ${input.reference.trim()}`);
  if (input.altPhoneDigits?.trim()) parts.push(`Tel. zona: ${input.altPhoneDigits.trim()}`);
  return parts.join(" · ").slice(0, 200);
}

// ─── Person Name Normalization & Validation ───

const PERSON_NAME_REGEX = /^[\p{L}\s.''-]+$/u;

const personNameLowercaseConnectors = new Set([
  "de",
  "del",
  "la",
  "las",
  "los",
  "y",
  "e",
  "da",
  "do",
]);

export function normalizePersonName(value: string): string {
  const cleaned = value.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  return cleaned
    .split(" ")
    .map((word, index) => {
      const lower = word.toLocaleLowerCase("es-CO");
      if (index > 0 && personNameLowercaseConnectors.has(lower)) return lower;
      return lower
        .split(/([-''’])/u)
        .map((segment) => segment.replace(/\p{L}/u, (letter) => letter.toLocaleUpperCase("es-CO")))
        .join("");
    })
    .join(" ");
}

export function validatePersonName(
  value: string,
  options: {
    readonly label?: string;
    readonly maxWords?: number;
    readonly required?: boolean;
  } = {},
): string | undefined {
  const { label = "este campo", maxWords = 5, required = true } = options;
  const trimmed = value.trim();
  if (!trimmed) return required ? `Ingresa ${label}.` : undefined;
  if (trimmed.length < 2) return "Ingresa al menos 2 letras.";
  if (!PERSON_NAME_REGEX.test(trimmed)) {
    return "Usa solo letras y espacios, sin números ni símbolos.";
  }
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount > maxWords) return `Ingresa máximo ${maxWords} palabras.`;
  return undefined;
}

// ─── Email Domain Autocomplete & Typo Fixer ───

const COMMON_EMAIL_DOMAINS: readonly string[] = [
  "gmail.com",
  "hotmail.com",
  "outlook.com",
  "yahoo.com",
  "live.com",
  "icloud.com",
  "protonmail.com",
  "yahoo.es",
  "hotmail.es",
  "outlook.es",
];

const emailDomainTypoMap: Readonly<Record<string, string>> = {
  "gmial.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.con": "gmail.com",
  "gmaill.com": "gmail.com",
  "gemail.com": "gmail.com",
  "hotnail.com": "hotmail.com",
  "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "hotmaill.com": "hotmail.com",
  "hormail.com": "hotmail.com",
  "hotmail.co": "hotmail.com",
  "outlok.com": "outlook.com",
  "outloo.com": "outlook.com",
  "ourlook.com": "outlook.com",
  "yaho.com": "yahoo.com",
  "yhaoo.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yahho.com": "yahoo.com",
  "iclod.com": "icloud.com",
  "icould.com": "icloud.com",
  "iclud.com": "icloud.com",
};

export function suggestEmailDomains(input: string, limit = 5): readonly string[] {
  const cleaned = input.replace(/\s/g, "");
  const atIndex = cleaned.indexOf("@");
  if (atIndex <= 0) return [];
  const local = cleaned.slice(0, atIndex);
  const partialDomain = cleaned.slice(atIndex + 1).toLowerCase();
  if (partialDomain.includes(".") && !partialDomain.endsWith(".")) return [];
  const matches = partialDomain
    ? COMMON_EMAIL_DOMAINS.filter((domain) => domain.startsWith(partialDomain))
    : COMMON_EMAIL_DOMAINS;
  return matches.slice(0, limit).map((domain) => `${local}@${domain}`);
}

export function detectEmailTypo(email: string): string | null {
  const cleaned = email.replace(/\s/g, "").toLowerCase();
  const atIndex = cleaned.indexOf("@");
  if (atIndex <= 0) return null;
  const local = cleaned.slice(0, atIndex);
  const domain = cleaned.slice(atIndex + 1);
  if (!Object.hasOwn(emailDomainTypoMap, domain)) return null;
  const fixed = emailDomainTypoMap[domain];
  return fixed ? `${local}@${fixed}` : null;
}

// ─── DANE Display Formatting ───

const daneLowercaseConnectors = new Set(["de", "del", "la", "las", "los", "el", "y", "e", "en"]);

export function formatDaneDisplayName(raw: string): string {
  const trimmed = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!trimmed) return "";
  return trimmed
    .split(" ")
    .map((word, index) => {
      const bare = word.replace(/[,.;:]+$/u, "");
      const punct = word.slice(bare.length);
      const lower = bare.toLocaleLowerCase("es-CO");
      if (lower === "d.c" || lower === "d.c.") {
        return `D.C.${punct.replace(/^\./, "")}`;
      }
      if (index > 0 && daneLowercaseConnectors.has(lower)) {
        return `${lower}${punct}`;
      }
      const formatted = lower
        .split(/([-])/u)
        .map((part) => part.replace(/\p{L}/u, (letter) => letter.toLocaleUpperCase("es-CO")))
        .join("");
      return `${formatted}${punct}`;
    })
    .join(" ");
}
