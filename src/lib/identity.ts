/**
 * 协作者的显示名。
 *
 * 这是「自报昵称」，不是登录身份：同一浏览器里改个名字，新加的节点就会记新名字。
 * 已经写入节点的是添加当时的值，不会因为后来改名而改变。
 */
export const NICKNAME_KEY = 'ch10-history-tree:nickname';
export const DEFAULT_NICKNAME = '匿名同学';
export const LOCAL_NICKNAME = '本机';

export function loadNickname(): string {
  try {
    return window.localStorage.getItem(NICKNAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveNickname(name: string): void {
  try {
    window.localStorage.setItem(NICKNAME_KEY, name.trim());
  } catch {
    /* 隐私模式下忽略：本次会话内仍然有效 */
  }
}

/** 新节点写哪个名字：优先用本机昵称；协同模式没填就用匿名，单机模式标「本机」 */
export function currentCreator(collaborative: boolean): string {
  const name = loadNickname().trim();
  if (name) return name;
  return collaborative ? DEFAULT_NICKNAME : LOCAL_NICKNAME;
}
