/**
 * The fewest terminal rows the Transcription form is drawn in (ADR-0010,
 * ADR-0011): `hexagram-manual` refuses to start under it, and the Viewer
 * shows `tooShortNotice` in the form's place while the terminal is under
 * it during a Casting.
 */
export const transcriptionMinimumRows = 32
