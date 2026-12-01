declare module "culori" {
  export type Color = {
    mode: string;
    [channel: string]: number | string | undefined;
  };
  export function parse(color: string): Color | undefined;
  export function formatHex(color: Color): string;
}
