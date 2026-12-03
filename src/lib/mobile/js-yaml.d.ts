// Minimal typing for the one function the contract test uses (js-yaml is already in the dependency tree via eslint).
declare module "js-yaml" {
  export function load(text: string): unknown;
  const yaml: { load: typeof load };
  export default yaml;
}
