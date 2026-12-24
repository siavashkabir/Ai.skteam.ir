import type { SocialGateway, SocialPlatform } from "./types";

/** One registry so a new platform plugs in without changing history, assistant or UI routes. */
const gateways = new Map<SocialPlatform, SocialGateway>();

export function registerSocialGateway(gateway: SocialGateway): void {
  gateways.set(gateway.platform, gateway);
}

export function getSocialGateway(platform: SocialPlatform): SocialGateway | null {
  return gateways.get(platform) ?? null;
}

export function clearSocialGatewaysForTests(): void {
  gateways.clear();
}

export function supportedPlatforms(): SocialPlatform[] {
  return [...gateways.keys()];
}
