export const acmeApi = {
	spec: {
		openapi: "3.1.0",
		paths: {
			"/users": {
				get: {
					operationId: "listUsers",
					tags: ["Users"],
					summary: "List users",
					responses: { "200": { description: "OK" } },
				},
				post: {
					operationId: "createUser",
					tags: ["Users"],
					summary: "Create a user",
					requestBody: {
						required: true,
						content: { "application/json": { schema: { $ref: "#/components/schemas/NewUser" } } },
					},
					responses: {
						"201": {
							description: "Created",
							content: { "application/json": { schema: { $ref: "#/components/schemas/User" } } },
						},
					},
				},
			},
		},
		components: {
			schemas: {
				Profile: { type: "object", properties: { bio: { type: "string" } } },
				NewUser: {
					type: "object",
					required: ["name"],
					properties: {
						name: { type: "string" },
						profile: { $ref: "#/components/schemas/Profile" },
					},
				},
				User: {
					type: "object",
					properties: { id: { type: "string" }, profile: { $ref: "#/components/schemas/Profile" } },
				},
			},
		},
	},
	baseUrl: "https://api.example.com/v1/",
} as const;

export const requestBodySchema = {
	description: "The request body as JSON; body field flags are merged over it",
	type: "object",
	properties: {
		name: { type: "string" },
		profile: { type: "object", properties: { bio: { type: "string" } } },
	},
};
export const userSchema = {
	type: "object",
	properties: {
		id: { type: "string" },
		profile: { type: "object", properties: { bio: { type: "string" } } },
	},
};
