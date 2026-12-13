/** A position chip's colours, by FPL's element_type (1 GK, 2 DEF, 3 MID, 4 FWD); theme tokens from globals.css. */
export function getPositionColor(elementTypeId: number): string {
  switch (elementTypeId) {
    case 1:
      return "bg-gk text-gk-fg";
    case 2:
      return "bg-def text-def-fg";
    case 3:
      return "bg-mid text-mid-fg";
    case 4:
      return "bg-fwd text-fwd-fg";
    default:
      return "bg-nav-active text-fg2";
  }
}

/** Good form in the accent colour, middling in amber, poor in red (each 4.5:1 or more in both themes). */
export function getFormColor(form: number | string): string {
  const formValue = Number(form);
  if (formValue >= 7) return "text-brand";
  if (formValue >= 5) return "text-gold";
  return "text-danger";
}
