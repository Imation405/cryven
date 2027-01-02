const key = "cryven-guest-v1";
export const read = () => localStorage.getItem(key);
export const write = (value: string) => localStorage.setItem(key, value);

const developer = "cryven-developer-v1";
export const readDeveloper = () => localStorage.getItem(developer) === "1";
export const writeDeveloper = (enabled: boolean) => localStorage.setItem(developer, enabled ? "1" : "0");
