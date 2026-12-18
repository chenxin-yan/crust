/**
 * What one build distributes: a runtime `package` (a root-only JavaScript
 * bundle that needs the runtime installed) or standalone `binary` executables
 * in platform packages behind a Node launcher.
 */
export const ARTIFACT_KINDS = ["package", "binary"] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];
