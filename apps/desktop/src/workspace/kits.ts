/**
 * What the kit maker hands the app (CLAUDE.md section 10). The kit maker is a Python tool
 * (tools/kits): it paints a kit's textures from a design. The app does not paint. It asks its
 * data source for pictures of a design, so what is on screen is what the tool paints.
 */

/** A design painted small, two pictures of it, each a PNG as a `data:` address. */
export interface KitPicture {
  /** The shirt's texture as the game has it: front, back, sleeves and side panels laid out flat. */
  flat: string;
  /** The same texture put together as a shirt, front and back. */
  shirt: string;
}

/** What the dev server answers a preview with: the pictures in the order of the designs, each PNG in base64. */
export interface KitPreviewAnswer {
  pictures: { flat: string; shirt: string }[];
}

/** A PNG in base64 as an address an `<img>` can show. Nothing is fetched for it. */
export function pngAddress(base64: string): string {
  return `data:image/png;base64,${base64}`;
}
