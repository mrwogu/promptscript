/**
 * Flags which the browser remembers. Its storage can be blocked, full or lack its
 * methods, and then the page goes on without them.
 */

type Area = 'localStorage' | 'sessionStorage';

export function hasFlag(area: Area, key: string): boolean {
  try {
    return window[area].getItem(key) !== null;
  } catch {
    return false;
  }
}

export function setFlag(area: Area, key: string): void {
  try {
    window[area].setItem(key, '1');
  } catch (error) {
    console.warn('Could not remember a setting:', error);
  }
}
