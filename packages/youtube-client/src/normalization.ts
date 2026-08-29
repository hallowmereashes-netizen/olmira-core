import type { LegacyCompetitorChannel, LegacyCompetitorVideo, RadarChannel, RadarThumbnail, RadarVideo, RadarVideoFormat } from "./contracts.js";

export const classifyRadarVideoFormat = (durationSeconds: number | undefined): RadarVideoFormat => {
  if (!durationSeconds || durationSeconds <= 0) return "unknown";
  return durationSeconds <= 180 ? "short-form-candidate" : "long-form";
};

export const parseIsoDurationSeconds = (duration: string | null | undefined): number | undefined => {
  if (!duration) return undefined;
  const match = duration.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/);
  if (!match) return undefined;
  const [, days = "0", hours = "0", minutes = "0", seconds = "0"] = match;
  return Number(days) * 86_400 + Number(hours) * 3_600 + Number(minutes) * 60 + Number(seconds);
};

export const parseCount = (value: string | number | null | undefined): number | undefined => {
  if (value === null || value === undefined || value === "") return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
};

export const normalizeThumbnails = (
  input: Readonly<Record<string, { url?: string | null; width?: number | null; height?: number | null }>> | null | undefined,
): RadarThumbnail[] => Object.values(input ?? {})
  .filter((item): item is { url: string; width?: number | null; height?: number | null } => typeof item.url === "string" && item.url.startsWith("https://"))
  .map((item) => ({
    url: item.url,
    ...(item.width == null ? {} : { width: item.width }),
    ...(item.height == null ? {} : { height: item.height }),
  }));

export const toLegacyCompetitorChannel = (channel: RadarChannel, now = new Date().toISOString()): LegacyCompetitorChannel => ({
  id: channel.id,
  projectId: channel.projectId,
  channelId: channel.channelId,
  name: channel.title,
  url: `https://www.youtube.com/channel/${channel.providerChannelId}`,
  ...(channel.subscriberCount === undefined ? {} : { subscriberCount: channel.subscriberCount }),
  createdAt: now,
  updatedAt: now,
});

export const toLegacyCompetitorVideo = (video: RadarVideo, competitorId: string, now = new Date().toISOString()): LegacyCompetitorVideo => ({
  id: video.id,
  projectId: video.projectId,
  channelId: video.channelId,
  competitorId,
  title: video.title,
  url: `https://www.youtube.com/watch?v=${video.providerVideoId}`,
  publishedAt: video.publishedAt,
  ...(video.durationSeconds === undefined ? {} : { durationSeconds: video.durationSeconds }),
  viewCount: video.viewCount,
  ...(video.likeCount === undefined ? {} : { likeCount: video.likeCount }),
  ...(video.commentCount === undefined ? {} : { commentCount: video.commentCount }),
  format: video.format,
  createdAt: now,
});
