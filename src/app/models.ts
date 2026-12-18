export interface ModelSpec {
  name: string;
  /** Nominal battery capacity, from the Power Station's label. */
  capacityWh: number;
}

/** Keyed by the model code from Query 0A. Add a model only with a label- or datasheet-confirmed capacity. */
const MODELS: Record<string, ModelSpec> = {
  MGI032GR1HEU: { name: 'INFINITY 1000', capacityWh: 1004 },
};

export function modelSpec(modelCode: string | undefined): ModelSpec | null {
  return (modelCode && Object.hasOwn(MODELS, modelCode) && MODELS[modelCode]) || null;
}
