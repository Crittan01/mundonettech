export interface SmartFieldProps {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly defaultValue?: string | null | undefined;
  readonly description?: string | undefined;
  readonly impact?: string | undefined;
  readonly impactHref?: string | undefined;
  readonly optional?: boolean | undefined;
  readonly required?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly error?: string | undefined;
  readonly onValueChange?: ((serializedValue: string) => void) | undefined;
}

export interface DaneOption {
  readonly code: string;
  readonly name: string;
  readonly departmentCode: string;
  readonly departmentName: string;
  readonly locationType?: string | undefined;
}
