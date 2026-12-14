// Escape sequences measure zero columns the way Bun's recognizer treats them,
// which node:util.stripVTControlCharacters does not: CSI runs through its final
// byte (colon SGR parameters included) or to the end of the string; OSC runs to
// BEL/ST, DCS/SOS/PM/APC to ST only, each else to the end of the string; nF and
// two-byte ESC sequences drop their trailing byte(s). CAN, SUB and C1 ST abort a sequence.
export const ansi: RegExp =
	// oxlint-disable-next-line no-control-regex -- CSI, OSC, string controls, nF and two-byte escapes.
	/(?:\u001b\[|\u009b)[^\u001b\u0018\u001a\u009c@-~]*[@-~\u0018\u001a\u009c]?|(?:\u001b\]|\u009d)[^\u0007\u001b\u0018\u001a\u009c]*(?:\u0007|\u001b\\|[\u0018\u001a\u009c])?|(?:\u001b[PX^_]|[\u0090\u0098\u009e\u009f])[^\u001b\u0018\u001a\u009c]*(?:\u001b\\|[\u0018\u001a\u009c])?|\u001b[ -/][^\u001b]?|\u001b[\u0018\u001a\u009c0-~]?/g;
