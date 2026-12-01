declare module "culori" {
  export type Color = {
    mode: string;
    [channel: string]: number | string | undefined;
  };
  export function parse(color: string): Color | undefined;
  export function formatHex(color: Color): string;
  export function differenceCiede2000(Kl?: number, Kc?: number, Kh?: number): {
    (std: Color, smp: Color): number;
  };
}
