/* eslint-disable @next/next/no-img-element -- Blob URLs of any size; a plain img keeps the aspect ratio with object-cover. */
/** A person's photo in a circle, or their initials when there's none. Never stretched (object-cover). */
export function BarberAvatar({ name, photoUrl, size = 28 }: { name: string; photoUrl: string | null | undefined; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  const style = { width: size, height: size };
  if (photoUrl) {
    return <img src={photoUrl} alt={name} style={style} className="shrink-0 rounded-full object-cover" />;
  }
  return (
    <span
      style={{ ...style, fontSize: Math.max(10, size * 0.38) }}
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-zinc-200 font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
    >
      {initials}
    </span>
  );
}
