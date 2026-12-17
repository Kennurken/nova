/**
 * A picked picture → a small square JPEG as a data URL (DF5). Drawing it on a canvas turns
 * it the right way up and leaves the metadata behind, the place of shooting included; the
 * API checks both again.
 */

/** Side of the stored square, px: 112 CSS px on a 2.5x screen and a bit more. */
const SIDE = 320;
/** The API's limit (`app/profiles/photo.py`). */
const MAX_BYTES = 100_000;

/** The centred square of a `width` x `height` picture. */
export function squareOf(width: number, height: number) {
  const side = Math.min(width, height);
  return { x: (width - side) / 2, y: (height - side) / 2, side };
}

function jpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("cannot read the photo"));
    reader.readAsDataURL(blob);
  });
}

/** Throws when the browser cannot read the file as a picture. */
export async function squarePhoto(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = SIDE;
    canvas.height = SIDE;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    // JPEG has no transparency: a see-through PNG gets white instead of black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, SIDE, SIDE);
    context.imageSmoothingQuality = "high";
    const { x, y, side } = squareOf(bitmap.width, bitmap.height);
    context.drawImage(bitmap, x, y, side, side, 0, 0, SIDE, SIDE);
    for (const quality of [0.86, 0.7, 0.5]) {
      const blob = await jpeg(canvas, quality);
      if (blob?.type === "image/jpeg" && blob.size <= MAX_BYTES) return await dataUrl(blob);
    }
    throw new Error("the photo does not fit");
  } finally {
    bitmap.close();
  }
}
