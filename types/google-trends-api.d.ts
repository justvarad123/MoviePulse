declare module "google-trends-api" {
  type Opts = { keyword: string | string[]; geo?: string; startTime?: Date; endTime?: Date; resolution?: string; hl?: string };
  const api: {
    interestOverTime(opts: Opts): Promise<string>;
    interestByRegion(opts: Opts): Promise<string>;
  };
  export default api;
}
