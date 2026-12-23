import Image from "next/image";

export default function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <Image
        src="/bandmates-band-logo.png"
        alt=""
        width={768}
        height={960}
        sizes="34px"
      />
    </span>
  );
}
