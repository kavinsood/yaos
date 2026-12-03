// The real-Obsidian bench boxes on Cloudflare Containers (kavin-individual-account; deploy: cf deploy --profile yaos-bench).
// DevBox (standard-4): repo, worktrees, builds, fix verification. SoakBox (standard-3, x2): endless real-app sessions.
// Both use the durable_object scheduling policy, the one that supports filesystem snapshots: a box's disk survives
// its container (src/index.ts). The instance size is chosen at start, in src/index.ts.
// cf (1.0.0-beta.5) drops ssh settings for durable-object applications, so ./ssh.sh sets them after a deploy.
import { defineConfig, defineContainer, exports, triggers } from "cf/config";

const images = { base: { dockerfile: "../Dockerfile", buildContext: ".." } };
const box = (name: string) => defineContainer({ name, schedulingPolicy: "durable-object", images });
const devBox = box("yaos-bench-dev");
const soakBox = box("yaos-bench-soak");

export default defineConfig({
	worker: {
		name: "yaos-bench-boxes",
		compatibilityDate: "2026-10-01",
		entrypoint: "./src/index.ts",
		workersDev: true,
		observability: { logs: { enabled: true } },
		exports: {
			DevBox: exports.durableObject({ storage: "sqlite", container: devBox }),
			SoakBox: exports.durableObject({ storage: "sqlite", container: soakBox }),
		},
		triggers: [triggers.scheduled({ schedule: "* * * * *" })],
	},
	containers: [devBox, soakBox],
});
