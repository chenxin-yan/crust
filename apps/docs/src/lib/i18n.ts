import enHome from "../messages/en/home.json" with { type: "json" };
import enUi from "../messages/en/ui.json" with { type: "json" };
import esHome from "../messages/es/home.json" with { type: "json" };
import esUi from "../messages/es/ui.json" with { type: "json" };
import jaHome from "../messages/ja/home.json" with { type: "json" };
import jaUi from "../messages/ja/ui.json" with { type: "json" };
import zhHome from "../messages/zh-Hans/home.json" with { type: "json" };
import zhUi from "../messages/zh-Hans/ui.json" with { type: "json" };
import type { Locale } from "./locales.ts";

export const homeMessages: Record<Locale, typeof enHome> = {
	en: enHome,
	ja: jaHome,
	es: esHome,
	"zh-Hans": zhHome,
};
export const uiMessages: Record<Locale, typeof enUi> = {
	en: enUi,
	ja: jaUi,
	es: esUi,
	"zh-Hans": zhUi,
};
