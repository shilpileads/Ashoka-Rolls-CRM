/** The identity of one alert (what, which company, which enquiry): what the × stores so it stays gone. */
export const askKey = (a: { kind: string; client_id: number; enquiry_id?: number }) => `${a.kind}:${a.client_id}:${a.enquiry_id ?? 0}`;
