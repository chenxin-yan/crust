import { Crust, defineCommand, defineExtension } from "@crustjs/core";
import { help } from "@crustjs/extensions";
import { describe, expect, it, vi } from "vite-plus/test";

import { defined } from "../tests/helpers.ts";
import { man } from "./extension.ts";
import { renderManPageMdoc } from "./mdoc.ts";

const leaf = (name: string) => defineCommand(name, (cmd) => cmd.action(() => {}));

describe("renderManPageMdoc", () => {
	it("renders a subcommand's page with its own sections, linked to its parent and children", async () => {
		const app = new Crust("demo").add(
			defineCommand(
				"config",
				{
					description: "Manage settings",
					sections: [
						{ title: "Overview", body: "config body" },
						{ title: "Details", body: "config details" },
					],
				},
				(cmd) =>
					cmd
						.add(
							defineCommand(
								"set",
								{ sections: [{ title: "Examples", body: "config set body" }] },
								(subcommand) => subcommand.args({ name: "key", type: "string" }).action(() => {}),
							),
						)
						.add(defineCommand("get", (subcommand) => subcommand.action(() => {})))
						.action(() => {}),
			),
		);
		const root = await app.snapshot();

		const config = renderManPageMdoc({ root, path: ["config"], date: "January 1, 2026" });
		expect(config).toContain(
			".Dt DEMO_CONFIG 1\n.Os\n.Sh NAME\n.Nm demo-config\n.Nd Manage settings",
		);
		expect(config).toContain(".Bd -literal\ndemo config\n.Ed");
		expect(config).toContain(".Sh OVERVIEW\nconfig body\n.Sh DETAILS\nconfig details");
		expect(config).not.toContain("config set body");
		expect(config).toMatch(
			/\.Sh SEE ALSO\n\.Xr demo 1 ,\n\.Xr demo-config-get 1 ,\n\.Xr demo-config-set 1\n$/,
		);

		const set = renderManPageMdoc({ root, path: ["config", "set"] });
		expect(set).toContain(".Nm demo-config-set");
		expect(set).toContain(".Sh ARGUMENTS");
		expect(set).toContain(".Sh EXAMPLES\nconfig set body");
		expect(set).toMatch(/\.Sh SEE ALSO\n\.Xr demo-config 1\n$/);

		// The root page lists its children, not their sections.
		const rootPage = renderManPageMdoc({ root });
		expect(rootPage).not.toContain("config body");
		expect(rootPage).toMatch(/\.Sh SEE ALSO\n\.Xr demo-config 1\n$/);
	});

	it("filters a page's sections by audience, and gives hidden commands no page", async () => {
		const app = new Crust("demo")
			.add(
				defineCommand(
					"publish",
					{
						sections: [
							{ title: "Man notes", body: "man body", only: [man.id] },
							{ title: "Other notes", body: "other body", except: [man.id] },
						],
					},
					(cmd) => cmd.action(() => {}),
				),
			)
			.add(defineCommand("internal", { hidden: true }, (cmd) => cmd.action(() => {})));
		const root = await app.snapshot();

		const output = renderManPageMdoc({ root, path: ["publish"] });
		expect(output).toContain(".Sh MAN NOTES\nman body");
		expect(output).not.toContain("other body");
		expect(renderManPageMdoc({ root })).not.toContain("internal");
		expect(() => renderManPageMdoc({ root, path: ["internal"] })).toThrow(
			'No manual page for "demo internal": no visible command has that path',
		);
	});

	it("honors only and except audiences", async () => {
		const other = "acme:other";
		const snapshot = await new Crust("demo", {
			sections: [
				{ title: "MAN ONLY", body: "visible", only: [man.id] },
				{ title: "OTHER ONLY", body: "hidden", only: [other] },
				{ title: "NOT MAN", body: "hidden", except: [man.id] },
			],
		}).snapshot();
		const output = renderManPageMdoc({ root: snapshot });
		expect(output).toContain(".Sh MAN ONLY");
		expect(output).not.toContain(".Sh OTHER ONLY");
		expect(output).not.toContain(".Sh NOT MAN");
	});

	it("includes NAME SYNOPSIS SUBCOMMANDS OPTIONS", async () => {
		const app = new Crust("demo", { description: "Demo CLI for tests." })
			.extend(help())
			.flags({
				verbose: {
					type: "boolean",
					short: "v",
					description: "Verbose",
				},
			})
			.add(defineCommand("ping", { description: "Ping" }, (cmd) => cmd.action(() => {})));

		const root = await app.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).toContain(".Sh NAME");
		expect(mdoc).toContain(".Nm demo");
		expect(mdoc).toContain(".Nd Demo CLI for tests.");
		expect(mdoc).toContain(".Sh SYNOPSIS");
		expect(mdoc).toContain("demo <command>");
		expect(mdoc).toContain(".Sh SUBCOMMANDS");
		expect(mdoc).toContain(".It Nm ping");
		expect(mdoc).toContain(".Sh OPTIONS");
		expect(mdoc).toContain(".It Fl v , Fl Fl verbose\n");
	});

	it("marks the value argument of value flags with Ar, by its valueName, and repeatable flags with ...", async () => {
		const root = await new Crust("demo")
			.flags({
				count: { type: "number", short: "c" },
				yes: { type: "boolean", default: true },
				level: { type: "count", short: "l" },
				memory: { type: "string", valueName: "bytes", multiple: true },
			})
			.action(() => {})
			.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).toContain(".It Fl c , Fl Fl count Ar number\n");
		expect(mdoc).toContain(".It Fl Fl yes , Fl Fl no-yes\n");
		expect(mdoc).toContain(".It Fl l , Fl Fl level ...\n");
		expect(mdoc).toContain(".It Fl Fl memory Ar bytes ...\n");
		expect(mdoc).toContain(".Bl -tag -width 18n");
	});

	it("renders .group() headings as subsections and examples as an EXAMPLES section", async () => {
		const root = await new Crust("demo", { examples: ["demo deploy prod"] })
			.add(leaf("misc"))
			.group("Core", (g) => g.add(leaf("deploy")))
			.group("Resources", (g) => g.flags({ memory: { type: "string" } }))
			.flags({ verbose: { type: "boolean" } })
			.action(() => {})
			.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).toContain(
			[
				".Sh SUBCOMMANDS",
				".Ss Core",
				".Bl -tag -width 8n",
				".It Nm deploy",
				".El",
				".Ss Additional commands",
				".Bl -tag -width 8n",
				".It Nm misc",
				".El",
				".Sh OPTIONS",
				".Bl -tag -width 9n",
				".It Fl Fl verbose",
				".El",
				".Ss Resources",
				".Bl -tag -width 15n",
				".It Fl Fl memory Ar string",
				".El",
				".Sh EXAMPLES",
				".Bd -literal -offset indent",
				"demo deploy prod",
				".Ed",
			].join("\n"),
		);
	});

	it("titles a .group() of commands when it is the only group", async () => {
		const root = await new Crust("demo")
			.group("Core", (g) => g.add(defineCommand("deploy", (cmd) => cmd.action(() => {}))))
			.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).toContain(".Sh SUBCOMMANDS\n.Ss Core\n.Bl -tag -width 8n\n.It Nm deploy\n");
	});

	it("lists inherited flags before .group() subsections when no own flag is ungrouped", async () => {
		const root = await new Crust("demo")
			.extend(help())
			.group("Resources", (g) => g.flags({ memory: { type: "string" } }))
			.action(() => {})
			.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).toContain(
			[
				".Sh OPTIONS",
				".Bl -tag -width 10n",
				".It Fl h , Fl Fl help",
				"Show help",
				".El",
				".Ss Resources",
			].join("\n"),
		);
	});

	it("reads no env or deprecated annotation from an Extension's argument field", async () => {
		const owned = { env: { hint: "local" }, deprecated: "x" };
		// The types reject `env` and `deprecated` on an argument, so they are added after its type is fixed, as the keys an Extension owns.
		const arg = { name: "file", type: "string" as const, description: "The file" };
		Object.assign(arg, owned);
		const app = new Crust("x")
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `env` and `deprecated` are keys no package adds to arguments; owning them lets the argument below carry them
			.extend(defineExtension("owner").owns("env" as never, "deprecated" as never))
			.args(arg)
			.action(() => {});

		const mdoc = renderManPageMdoc({ root: await app.snapshot() });

		expect(mdoc).toContain(".It Ar file\nThe file\n");
	});

	it("escapes leading dots in descriptions and .Nd", async () => {
		const app = new Crust("x", {
			description: ".config is read automatically.",
		}).action(() => {});

		const root = await app.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).toMatch(/\.Nd .*\\&\.config is read automatically\./);
		expect(mdoc).toContain(".Sh DESCRIPTION\n\\&.config is read automatically.");
	});

	it("appends metadata sections after built-ins and escapes body lines", async () => {
		const app = new Crust("demo", {
			sections: [{ title: "Extra notes", body: ".config is supported.\nMore details." }],
		})
			.extend(
				defineExtension("docs").sections(() => [
					{
						command: [],
						title: "Extra notes",
						body: "Extension details.",
					},
					{
						command: [],
						title: String.raw`C:\paths`,
						body: "'quoted lines are escaped.",
					},
				]),
			)
			.flags({ verbose: { type: "boolean" } })
			.action(() => {});

		const root = await app.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).toContain(
			".Sh EXTRA NOTES\n\\&.config is supported.\nMore details.\nExtension details.",
		);
		expect(mdoc.match(/^\.Sh EXTRA NOTES$/gm)).toHaveLength(1);
		expect(mdoc.indexOf(".Sh EXTRA NOTES")).toBeGreaterThan(mdoc.indexOf(".Sh OPTIONS"));
		// Extension-contributed section renders after authored ones, with roff escaping.
		expect(mdoc).toContain(".Sh C:\\ePATHS\n\\&'quoted lines are escaped.");
		expect(mdoc.indexOf(String.raw`.Sh C:\ePATHS`)).toBeGreaterThan(
			mdoc.indexOf(".Sh EXTRA NOTES"),
		);
	});

	it("renders a literal section's lines as a literal display, as completion's Setup is", async () => {
		const app = new Crust("demo", {
			sections: [
				{
					title: "Setup",
					literal: true,
					// CRLF, as a Windows editor writes it: the continuation's backslash must end its line.
					body: "# bash, in ~/.bashrc\r\nsource <(demo completion \\\r\n  bash)",
				},
			],
		}).action(() => {});
		const mdoc = renderManPageMdoc({ root: await app.snapshot(), section: 1 });

		expect(mdoc).toContain(
			".Sh SETUP\n.Bd -literal -offset indent\n# bash, in ~/.bashrc\nsource <(demo completion \\e\n  bash)\n.Ed",
		);
	});

	it("escapes backslashes in plain-text descriptions, bodies and synopsis", async () => {
		const app = new Crust("x", {
			description: String.raw`Reads C:\tmp\x.ini, not \fBbold.`,
			usage: "x \\fB[options]\n.x --help",
			sections: [{ title: "Notes", body: String.raw`\fBliteral\fR text` }],
		})
			.flags({
				path: { type: "string", description: String.raw`Path like \n`, default: String.raw`C:\x` },
			})
			.action(() => {});
		const root = await app.snapshot();
		const mdoc = renderManPageMdoc({ root });

		expect(mdoc).toContain(String.raw`.Nd Reads C:\etmp\ex.ini, not \efBbold.`);
		expect(mdoc).toContain(".Sh DESCRIPTION\nReads C:\\etmp\\ex.ini, not \\efBbold.");
		expect(mdoc).toContain(".Sh NOTES\n\\efBliteral\\efR text");
		expect(mdoc).toContain(String.raw`Path like \en`);
		expect(mdoc).toContain(String.raw`[default: "C:\e\ex"]`);
		expect(mdoc).toContain(".Bd -literal\nx \\efB[options]\n\\&.x --help\n.Ed");
		expect(mdoc).not.toMatch(/(^|[^\\])\\[fn]/);
	});

	it("keeps author text in a macro argument on its line, with backslashes escaped", async () => {
		const root = await new Crust("x\n.Sh ROOT")
			.group("Main\n.Sh COMMANDS", (g) => g.add(leaf("deploy")))
			.group("Main\r\n.Sh FLAGS", (g) =>
				g.flags({ out: { type: "string", short: "\\", valueName: "file\n.Sh VALUE" } }),
			)
			.args({ name: "input\n.Sh ARG", type: "string", variadic: true })
			.action(() => {})
			.snapshot();
		const mdoc = renderManPageMdoc({ root, date: "May 1, 2026\n.Sh DATE" });
		const child = renderManPageMdoc({ root, path: ["deploy"] });

		expect(mdoc).toContain(".Dd May 1, 2026 .Sh DATE\n");
		expect(mdoc).toContain(".Ss Main .Sh COMMANDS\n");
		expect(mdoc).toContain(".Ss Main .Sh FLAGS\n");
		expect(mdoc).toContain(String.raw`.It Fl \e , Fl Fl out Ar file .Sh VALUE` + "\n");
		expect(mdoc).toContain(".Nm x .Sh ROOT\n");
		expect(mdoc).toContain(".It Ar input .Sh ARG ...\n");
		expect(mdoc).toContain(".Xr x .Sh ROOT-deploy 1\n");
		expect(child).toContain(".Nm x .Sh ROOT-deploy\n");
		expect(child).toContain(".Xr x .Sh ROOT 1\n");
		expect(`${mdoc}${child}`).not.toMatch(/^\.Sh (COMMANDS|FLAGS|VALUE|DATE|ROOT|ARG)$/m);
	});

	it("uses explicit date for .Dd", async () => {
		const app = new Crust("x").action(() => {});
		const root = await app.snapshot();
		const mdoc = renderManPageMdoc({
			root,
			date: "March 15, 2020",
		});
		expect(mdoc.startsWith(".Dd March 15, 2020\n")).toBe(true);
	});

	it("uses SOURCE_DATE_EPOCH when date omitted", async () => {
		vi.stubEnv("SOURCE_DATE_EPOCH", "86400");
		try {
			const app = new Crust("x").action(() => {});
			const root = await app.snapshot();
			const mdoc = renderManPageMdoc({ root });
			expect(mdoc.startsWith(".Dd January 2, 1970\n")).toBe(true);
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it("lists subcommands, flags and related pages by name, whatever their definition order", async () => {
		const root = await new Crust("demo")
			.flags({ zulu: { type: "boolean" }, alpha: { type: "boolean" }, mike: { type: "boolean" } })
			.add(leaf("zulu"), leaf("alpha"), leaf("mike"))
			.action(() => {})
			.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).toContain(
			".Sh SUBCOMMANDS\n.Bl -tag -width 8n\n.It Nm alpha\n.It Nm mike\n.It Nm zulu\n.El\n",
		);
		expect(mdoc).toContain(
			".Sh OPTIONS\n.Bl -tag -width 8n\n.It Fl Fl alpha\n.It Fl Fl mike\n.It Fl Fl zulu\n.El\n",
		);
		expect(mdoc).toMatch(
			/\.Sh SEE ALSO\n\.Xr demo-alpha 1 ,\n\.Xr demo-mike 1 ,\n\.Xr demo-zulu 1\n$/,
		);
	});

	it("renders subcommand aliases inline next to the canonical name", async () => {
		const app = new Crust("demo", { description: "Demo CLI for alias tests." })
			.add(
				defineCommand("issue", { description: "Manage issues", aliases: ["issues", "i"] }, (cmd) =>
					cmd.action(() => {}),
				),
			)
			.add(
				defineCommand("version", { description: "Show version" }, (cmd) => cmd.action(() => {})),
			);

		const root = await app.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).toContain(".Sh SUBCOMMANDS");
		// Aliases inline alongside the canonical name on the .It Nm line.
		expect(mdoc).toContain(".It Nm issue (issues, i)");
		// A command without aliases keeps the original (unparenthesised) form.
		expect(mdoc).toContain(".It Nm version");
		expect(mdoc).not.toContain(".It Nm version (");
		// Column width must accommodate the longer label — sanity-check that
		// the `.Bl -tag -width` directive uses a width >= the inline label.
		const widthMatch = mdoc.match(/\.Bl -tag -width (\d+)n/);
		expect(widthMatch).not.toBeNull();
		const width = Number(widthMatch?.[1]);
		expect(width).toBeGreaterThanOrEqual("issue (issues, i)".length);
	});

	it("omits the SUBCOMMANDS section entirely when every subcommand is hidden", async () => {
		const app = new Crust("demo")
			.add(
				defineCommand("__complete", { hidden: true, description: "Internal" }, (cmd) =>
					cmd.action(() => {}),
				),
			)
			.action(() => {});

		const root = await app.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).not.toContain(".Sh SUBCOMMANDS");
		expect(mdoc).not.toContain("__complete");
	});

	it("renders the flag `env` variable name after the description, never its value", async () => {
		const app = new Crust("demo", { description: "Demo." })
			.flags({ token: { type: "string", env: "HOME", description: "API token" } })
			.action(() => {});

		const root = await app.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).toContain("API token [env: HOME]");
		// HOME is set in every test environment; the page must show the name only.
		expect(process.env.HOME).toBeTruthy();
		expect(mdoc).not.toContain(defined(process.env.HOME, "HOME"));
	});

	it("marks deprecated flags and subcommands, and leaves hidden flags out", async () => {
		const app = new Crust("demo", { description: "Demo." })
			.flags({
				old: { type: "string", description: "Old", deprecated: "Use --new." },
				secret: { type: "boolean", hidden: true },
			})
			.add(defineCommand("scan", { deprecated: "Use scout." }, (c) => c.action(() => {})))
			.action(() => {});

		const mdoc = renderManPageMdoc({ root: await app.snapshot(), section: 1 });

		expect(mdoc).toContain("Old [deprecated: Use --new.]");
		expect(mdoc).toContain("[deprecated: Use scout.]");
		expect(mdoc).not.toContain("secret");
		expect(renderManPageMdoc({ root: await app.snapshot(), path: ["scan"], section: 1 })).toContain(
			".Sh DESCRIPTION\nNo description provided. [deprecated: Use scout.]\n",
		);
	});

	it("renders positional-arg `choices` in the ARGUMENTS section", async () => {
		const app = new Crust("demo", { description: "Demo." })
			.args({
				name: "env",
				type: "string",
				required: true,
				choices: ["dev", "staging", "prod"],
				description: "Target environment",
			})
			.action(() => {});

		const root = await app.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).toContain(".Sh ARGUMENTS");
		expect(mdoc).toContain(".It Ar env");
		expect(mdoc).toContain("Target environment [choices: dev, staging, prod]");
	});

	it('renders an "afterDoubleDash" argument after -- in SYNOPSIS and ARGUMENTS', async () => {
		const root = await new Crust("run", { description: "Run." })
			.args(
				{ name: "task", type: "string", required: true },
				{ name: "extra", type: "string", variadic: "afterDoubleDash" },
			)
			.snapshot();
		const mdoc = renderManPageMdoc({ root, section: 1 });

		expect(mdoc).toContain("run <task> [-- <extra>...]");
		expect(mdoc).toContain(String.raw`.It Fl \- Ar extra ...`);
	});
});
