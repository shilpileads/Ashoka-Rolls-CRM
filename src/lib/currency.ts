/** How a dollar figure is written on a quotation and in its messages. */
export const usdFmt = (v: number) => `USD ${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
