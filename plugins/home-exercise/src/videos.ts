export type ExerciseVideo = {
  title: string;
  platform: "Facebook" | "Instagram";
  url: string;
  embedUrl: string | null;
};

type VideoSource = {
  id: string;
  title?: string;
  embeddable?: boolean;
};

type InstagramSource = VideoSource & {
  kind?: "p" | "reel";
};

function createFacebookVideo(
  { id, title, embeddable = true }: VideoSource,
  index: number,
): ExerciseVideo {
  const url = `https://www.facebook.com/reel/${id}`;
  const params = new URLSearchParams({
    href: url,
    show_text: "false",
    autoplay: "true",
  });

  return {
    title: title ?? `Video ${index + 1}`,
    platform: "Facebook",
    url,
    embedUrl: embeddable
      ? `https://www.facebook.com/plugins/video.php?${params}`
      : null,
  };
}

function createInstagramVideo(
  { id, title, kind = "reel", embeddable = true }: InstagramSource,
  index: number,
): ExerciseVideo {
  const url = `https://www.instagram.com/${kind}/${id}/`;

  return {
    title: title ?? `Instagram reel ${index + 1}`,
    platform: "Instagram",
    url,
    embedUrl: embeddable ? `${url}embed/` : null,
  };
}

const facebookSources: VideoSource[] = [
  // Facebook blocks embedding this reel because it may contain third-party content.
  { id: "1769787580877366", embeddable: false },
  { id: "1120645943650988" },
  { id: "1389080110019221" },
  { id: "4173865219572219" },
  { id: "1410463174183727" },
];

const instagramSources: InstagramSource[] = [
  { id: "DbPGjjqpdsZ" },
  { id: "DPI0IrAkj2F" },
  { id: "Dc33wsisYgs" },
  { id: "DcUAY6CEoLe" },
  { id: "DcWCKumPHd9" },
  { id: "DZkLhmTP04I" },
  { id: "DWB3DkeCOZd" },
  { id: "DW9F4kYSz3K" },
  { id: "DWzNhfqDGyq" },
  { id: "DVcq0BSCGu8" },
  { id: "DXm2b1SiNUH" },
  { id: "DVb5vMWjeAl" },
  { id: "DHlriKOtv_t" },
  { id: "DGT0Ah-AT4u" },
  { id: "DGMJwE_yZyG" },
  { id: "DDaWyh4PdGa" },
  { id: "DEDp_DFIb4F" },
  { id: "DEUYGbxyxWz" },
  { id: "DDzmvgNizkY" },
  { id: "C_7kE8eSTK8" },
  { id: "C_KWk41Sbs0" },
  { id: "C9j3kXsyV70" },
  { id: "C9kUs3jSdrA" },
  { id: "C9YwZtFS4Y7" },
  { id: "C-pZCBlSRrh" },
  { id: "C-S0-VbStYs" },
  { id: "C-hsIAdSO8G" },
  { id: "C94jbvRhCsU" },
  { id: "C9XjRwxSLmq" },
  { id: "C9phwiNSOHl" },
  { id: "C8i15Grydf6" },
  { id: "C7ay-_NyglY" },
  { id: "C8qGGtmhjLQ" },
  { id: "C9Scq5NMkPR" },
  { id: "C6n4Mm6yPV-" },
  { id: "C40VF6LSM5j" },
];

export const videos: ExerciseVideo[] = [
  ...instagramSources.map(createInstagramVideo),
  ...facebookSources.map(createFacebookVideo),
];

export type VideoPreview = {
  title?: string;
  thumbnail?: string;
};
