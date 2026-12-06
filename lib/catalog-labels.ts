type Translator = {
  (key: string): string;
  has: (key: string) => boolean;
};

/**
 * Display name of a specialization from `admin.specializations.<code>`;
 * like visit types, names are not stored in the database. A code without
 * messages shows as readable text.
 *
 * @param tAdmin translator of the `admin` namespace
 */
export function specializationLabel(tAdmin: Translator, code: string) {
  return tAdmin.has(`specializations.${code}`)
    ? tAdmin(`specializations.${code}`)
    : code.replaceAll("_", " ");
}
