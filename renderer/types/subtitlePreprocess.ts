export interface SubtitlePreprocessOptions {
  titleCaseAllCaps?: boolean;
  originalAss?: boolean;
}

export const isAssFile = (path: string) => /\.(ass|ssa)$/i.test(path);
export const isAssCodec = (codec?: string) => /^(ass|ssa)$/i.test(codec ?? '');
