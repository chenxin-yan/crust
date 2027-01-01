import { isErrorCode } from "../src/json.ts";

function _invalidCode(code: string | number) {
	if (!isErrorCode(code)) {
		// @ts-expect-error -- a rejected code may still be a string
		code.toFixed();
	}
}
