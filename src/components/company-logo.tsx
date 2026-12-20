import Image from "next/image";

/**
 * The company's round logo on a white disc. The file is a circle with transparent corners
 * (public/logo.png, 256 px), so it stays round on any background, on screen and in print.
 */
export function CompanyLogo({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <Image
      src="/logo.png"
      alt="Exclusive Solutions Ltd."
      width={size}
      height={size}
      unoptimized
      priority
      className={`shrink-0 rounded-full bg-[#fff] ${className}`}
    />
  );
}
