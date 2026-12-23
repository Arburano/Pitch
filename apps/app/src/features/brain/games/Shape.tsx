/** Монохромні фігури: відмінності — за формою, не за кольором. */
export function Shape({ kind }: { kind: number }) {
  const common = { className: "fill-on-surface stroke-on-surface", strokeWidth: 0 };
  const shapes = [
    <circle key="c" cx="12" cy="12" r="7" {...common} />,
    <rect key="s" x="5.5" y="5.5" width="13" height="13" rx="1.5" {...common} />,
    <path key="t" d="M12 4.5 L19.5 18.5 H4.5 Z" {...common} />,
    <path key="d" d="M12 3.5 L20.5 12 L12 20.5 L3.5 12 Z" {...common} />,
    <path key="p" d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z" {...common} />,
    <circle
      key="r"
      cx="12"
      cy="12"
      r="6"
      className="fill-none stroke-on-surface"
      strokeWidth={2.5}
    />,
    <rect key="b" x="4" y="9.5" width="16" height="5" rx="1.5" {...common} />,
    <path
      key="x"
      d="M6 6 L18 18 M18 6 L6 18"
      className="fill-none stroke-on-surface"
      strokeWidth={3}
      strokeLinecap="round"
    />,
  ];
  return (
    <svg viewBox="0 0 24 24" className="size-[70%]" aria-hidden="true">
      {shapes[kind % shapes.length]}
    </svg>
  );
}
