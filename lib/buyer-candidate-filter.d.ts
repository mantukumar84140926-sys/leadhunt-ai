export type BuyerCandidateInput = {
  url: string;
  title: string;
  snippet?: string;
  saleType?: string;
  sourceHost?: string;
  sourceBrandCore?: string;
};
export type BuyerEvidence = {
  acquisition: boolean;
  operator: boolean;
  category: boolean;
  evidenceScore: number;
};
export type QualifiedBuyerCandidate = {
  title: string;
  host: string;
  evidence: BuyerEvidence;
  url: string;
  website: string;
  snippet: string;
};
export function qualifyBuyerCandidate(input: BuyerCandidateInput): QualifiedBuyerCandidate | null;
export function dedupeBuyerCandidates<T extends { website: string }>(candidates: T[]): T[];
