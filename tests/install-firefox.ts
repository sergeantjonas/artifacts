import { execFileSync } from 'node:child_process';

/** Does nothing when it is there already. On GitHub it also needs libraries of the system. */
export default function installFirefox(): void {
  const deps = process.env.CI ? ['--with-deps'] : [];
  execFileSync('playwright', ['install', ...deps, 'firefox'], { stdio: 'inherit' });
}
