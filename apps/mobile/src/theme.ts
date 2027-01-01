export type Appearance = "system" | "light" | "dark";
export function mobileTheme(mode:Appearance, system:string|null) {
  const dark = mode==="dark" || (mode==="system" && system==="dark");
  return { dark, bg:dark?"#151826":"#f6f8fb", surface:dark?"#1e2232":"#ffffff",
    ink:dark?"#e7ebf7":"#202c4b", muted:dark?"#b2bcd3":"#515b73", line:dark?"#343a50":"#e9edf4", primary:"#3d5ee1", body:14 };
}
