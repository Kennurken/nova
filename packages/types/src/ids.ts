declare const brand: unique symbol;

/** Nominal type: a `UserId` cannot be passed where a `UniversityId` is expected. */
export type Brand<T, Name extends string> = T & { readonly [brand]: Name };

export type UniversityId = Brand<string, "UniversityId">;
export type UserId = Brand<string, "UserId">;

/**
 * Every record that belongs to a university carries its tenant id.
 * Data of one university is never visible to another (see docs/SECURITY_MODEL.md).
 */
export interface TenantScoped {
  readonly universityId: UniversityId;
}
