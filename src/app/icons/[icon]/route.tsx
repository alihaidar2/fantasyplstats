import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { APP_ICONS, iconSvg } from "@/lib/app-install";

// The home screen icons, drawn from icon.svg to out/icons/<name>.png. A route
// handler rather than Next's apple-icon file, whose drawn ones are written
// without a file extension, so the host couldn't tell they are PNGs.
export const dynamic = "force-static";
export const dynamicParams = false;

const fileOf = (iconPath: string) => path.posix.basename(iconPath);

export function generateStaticParams() {
  return APP_ICONS.map((icon) => ({ icon: fileOf(icon.path) }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ icon: string }> }) {
  const { icon: file } = await params;
  const icon = APP_ICONS.find((i) => fileOf(i.path) === file);
  if (!icon) return new Response(null, { status: 404 });
  const { size, shape } = icon;
  const svg = iconSvg(await readFile(path.join(process.cwd(), "src/app/icon.svg"), "utf8"), shape);
  return new ImageResponse(
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn into a PNG, never sent to a browser
    <img src={`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`} width={size} height={size} />,
    { width: size, height: size },
  );
}
