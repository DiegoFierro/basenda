/* Cursos por tema: agrupan tarjetas según la categoría de la hoja. */
export const TOPICS: Record<string, string> = {
  "numbers": "Números",
  "months of year": "Meses",
  "days of week": "Días de la semana",
  "color": "Colores",
  "body parts": "Partes del cuerpo",
};

export function inTopic(cat: string | undefined, key: string): boolean {
  return (cat ?? "").split(";").some((c) => c.replace("!", "").trim().toLowerCase() === key);
}
