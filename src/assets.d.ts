// `import ... with { type: "file" }` yields a file path string at runtime
// (embedded into the exe by `bun build --compile`).
declare module "*.css" {
	const path: string;
	export default path;
}
declare module "*.js" {
	const path: string;
	export default path;
}
declare module "*.png" {
	const path: string;
	export default path;
}
