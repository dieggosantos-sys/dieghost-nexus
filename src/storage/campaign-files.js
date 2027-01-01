import { mountLibraryStorage } from "./library-ui.js";

export const CAMPAIGN_FILE_LIMITS = Object.freeze({
  image: 10 * 1024 * 1024,
  document: 15 * 1024 * 1024,
  audioVideo: 25 * 1024 * 1024,
  name: 120,
  description: 500
});

// Compatibility entry point retained for older dashboard integrations.
// All campaign files now use the same metadata lifecycle and signed-download
// contract as the main library module.
export function mountCampaignFiles(options = {}) {
  return mountLibraryStorage(options);
}
