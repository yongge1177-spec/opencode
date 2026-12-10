interface HorusLogoProps {
  className?: string;
}

export function HorusLogo({ className = 'h-8 w-8' }: HorusLogoProps) {
  return (
    <span className={`inline-flex shrink-0 items-center justify-center select-none ${className}`}>
      <img
        src="/assets/horus-mascot.png"
        alt="Horus"
        draggable={false}
        className="h-full w-full object-contain pointer-events-none dark:invert"
      />
    </span>
  );
}
