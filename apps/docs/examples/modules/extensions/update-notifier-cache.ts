import { updateNotifier } from "@crustjs/extensions/update-notifier";
import type {
	UpdateNotifierCacheAdapter,
	UpdateNotifierState,
} from "@crustjs/extensions/update-notifier";

let state: UpdateNotifierState | undefined;
const adapter: UpdateNotifierCacheAdapter = {
	read: async () => state,
	write: async (nextState) => {
		state = nextState;
	},
};

updateNotifier({ packageName: "my-cli", cache: { adapter } });
