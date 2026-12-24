// Compile-time contracts, enforced by check:types (not vp test).

import { bearerAuth } from "crustjs/openapi";
import type { ApiAuth } from "crustjs/openapi";

import { LoginRequiredError } from "../src/errors.ts";
import type { OAuthError } from "../src/errors.ts";
// The client surface comes from the package root, as a consumer imports it.
import { createAuth } from "../src/index.ts";
import type {
	AuthClient,
	AuthError,
	AuthErrorCode,
	CreateAuthOptions,
	ProfileAuthClient,
} from "../src/index.ts";
import type { AuthorizationSession, AuthServer, TokenSet } from "../src/types.ts";

type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

declare const session: AuthorizationSession;
declare const server: AuthServer;

// The session and the server are read-only.
// @ts-expect-error -- readonly
session.redirectUri = "http://evil.example/cb";
// @ts-expect-error -- readonly
session.state = "x";
// @ts-expect-error -- readonly
server.tokenEndpoint = "https://evil.example/token";
// @ts-expect-error -- the verifier is not on the session
const _verifier = session.verifier;

declare const client: AuthClient;
declare const onUrl: Parameters<AuthClient["login"]>[0]["onUrl"];
declare const onCode: Parameters<AuthClient["login"]>[0]["onCode"];

// login() has no default output: both callbacks are required.
void client.login({ onUrl, onCode });
// @ts-expect-error -- onUrl is required
void client.login({ onCode });
// @ts-expect-error -- onCode is required
void client.login({ onUrl });
// @ts-expect-error -- the options are required
void client.login();
// The flow is one of three.
void client.login({ onUrl, onCode, flow: "browser" });
// @ts-expect-error -- not a flow
void client.login({ onUrl, onCode, flow: "web" });

declare const error: AuthError;
// A misspelled code does not compile; a real one narrows.
// @ts-expect-error -- not an AuthErrorCode
const _misspelled = error.code === "login-requird";
export type KeyErrorsAreAuthErrorCodes = Expect<
	Equal<Extract<AuthErrorCode, "credential-key">, "credential-key">
>;
const _narrowed = (caught: AuthError): "login-requires-interaction" | undefined =>
	caught.code === "login-requires-interaction" ? caught.code : undefined;
export type ProtocolCodesAreAuthErrorCodes = Expect<
	Equal<Extract<AuthErrorCode, OAuthError["code"]>, OAuthError["code"]>
>;

// The client's token() is bearerAuth()'s resolver as is, detached: it fits structurally, with no
// dependency between the packages.
export const clientAuth: ApiAuth = bearerAuth(client.token);

// Profiles are opt-in, also in the types: only a client created with `profiles` has them.
declare const serverOptions: Omit<CreateAuthOptions, "profiles">;
const withoutProfiles = createAuth(serverOptions);
// @ts-expect-error -- no profiles without the profiles option
const _profile = withoutProfiles.profile;
// @ts-expect-error -- no profiles without the profiles option
const _profiles = withoutProfiles.profiles;
declare const offStatus: Awaited<ReturnType<typeof withoutProfiles.status>>;
// @ts-expect-error -- a client without profiles never reports one
const _offStatusProfile = offStatus.profile;
const _withProfiles: ProfileAuthClient = createAuth({ ...serverOptions, profiles: {} });
// A variable of the wide options type may or may not turn profiles on: the four verbs only.
declare const wide: CreateAuthOptions;
// @ts-expect-error -- not known to have profiles
const _fromWide: ProfileAuthClient = createAuth(wide);

declare const profiled: ProfileAuthClient;
// A profile is the same four verbs; no name means the current profile.
export const profileAsClient: AuthClient = profiled.profile("work");
declare const flag: string | undefined;
void profiled.profile(flag).login({ onUrl, onCode });
// Only the client's own login() may store as another profile, named before or after sign-in.
void profiled.login({ onUrl, onCode, profile: "work" });
void profiled.login({ onUrl, onCode, profile: async (tokens: TokenSet) => tokens.scope ?? "x" });
// @ts-expect-error -- a profile's login() is already for that profile
void profiled.profile("work").login({ onUrl, onCode, profile: "other" });
// @ts-expect-error -- no profiles without the profiles option
void withoutProfiles.login({ onUrl, onCode, profile: "work" });
export const profileAuth: ApiAuth = bearerAuth(profiled.profile("work").token);
// @ts-expect-error -- use() needs a name
void profiled.profiles.use();

// The client names the profile in its errors; the public error class takes only a reason.
// @ts-expect-error -- no profile argument
new LoginRequiredError("missing", "work");
