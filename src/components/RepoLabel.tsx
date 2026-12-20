import { shortRepoName } from '../lib/filterEvents';

export function RepoLabel({
  repo,
  duplicateNames,
}: {
  repo: string;
  duplicateNames?: ReadonlySet<string>;
}) {
  const short = shortRepoName(repo);
  if (duplicateNames?.has(short.toLowerCase())) return repo;

  return (
    <>
      <span className="sm:hidden">{short}</span>
      <span className="hidden sm:inline">{repo}</span>
    </>
  );
}
