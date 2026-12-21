import { loadRepoConfig } from './repoSources';
import { failureReason } from './refreshError';

const config = await loadRepoConfig().catch((error) => {
  console.error(failureReason(error));
  process.exit(1);
});

console.log(`Loaded ${config.projectCount} project(s) from ${config.source}`);
console.log(
  `Resolved ${config.repos.length} unique GitHub repo(s) across ${Object.keys(config.groups).length} group(s)`,
);
for (const [group, repos] of Object.entries(config.groups)) {
  console.log(`  ${group}: ${repos.length} repo(s)`);
}
if (config.skippedLinkCount > 0) {
  console.log(`Skipped ${config.skippedLinkCount} non-repo link(s)`);
}
