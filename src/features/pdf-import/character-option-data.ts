import {
  candidateClassSchema,
  candidateFeatSchema,
  type CandidateClassData,
  type CandidateFeatData,
} from "./schemas";

const text = (formData: FormData, name: string, fallback = "") => {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : fallback;
};

const list = (value: string) =>
  value
    .split(/[,;]/)
    .map((item) => item.trim())
    .filter(Boolean);

const json = <T>(formData: FormData, name: string, fallback: T): T => {
  const value = text(formData, name);
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    throw new Error(`${name} must contain valid JSON.`);
  }
};

export function candidateClassFromFormData(
  formData: FormData,
  fallback: CandidateClassData,
): CandidateClassData {
  if (fallback.candidateKind === "SUBCLASS") {
    const features = fallback.subclass.features.map((feature, index) => ({
      ...feature,
      name: text(formData, `feature.${index}.name`, feature.name),
      level: Number(text(formData, `feature.${index}.level`, String(feature.level ?? ""))) || null,
      description: text(formData, `feature.${index}.description`, feature.description),
      excluded: formData.get(`feature.${index}.excluded`) === "on",
    }));
    return candidateClassSchema.parse({
      ...fallback,
      parentClassName: text(formData, "parentClassName", fallback.parentClassName ?? "") || null,
      subclass: {
        ...fallback.subclass,
        name: text(formData, "name", fallback.subclass.name),
        description: text(formData, "description", fallback.subclass.description ?? "") || null,
        features,
      },
    });
  }
  const hitDie = Number(text(formData, "hitDie", String(fallback.hitDie ?? "")));
  const progression = fallback.progression.map((row, index) => {
    const level = Number(text(formData, `progression.${index}.level`, String(row.level)));
    const bonus = text(
      formData,
      `progression.${index}.proficiencyBonus`,
      String(row.proficiencyBonus ?? ""),
    );
    return {
      ...row,
      level,
      proficiencyBonus: bonus === "" ? null : Number(bonus),
      featureNames: list(
        text(formData, `progression.${index}.featureNames`, row.featureNames.join(", ")),
      ),
      progressionData: json(formData, `progression.${index}.progressionData`, row.progressionData),
    };
  });
  const features = fallback.features.map((feature, index) => ({
    ...feature,
    name: text(formData, `feature.${index}.name`, feature.name),
    level: Number(text(formData, `feature.${index}.level`, String(feature.level ?? ""))) || null,
    description: text(formData, `feature.${index}.description`, feature.description),
    excluded: formData.get(`feature.${index}.excluded`) === "on",
  }));
  const subclasses = json(formData, "subclassesJson", fallback.subclasses).map(
    (subclass, subclassIndex) => ({
      ...subclass,
      name: text(formData, `subclass.${subclassIndex}.name`, subclass.name),
      description:
        text(formData, `subclass.${subclassIndex}.description`, subclass.description ?? "") || null,
      excluded: formData.get(`subclass.${subclassIndex}.excluded`) === "on",
      features: subclass.features.map((feature, featureIndex) => ({
        ...feature,
        name: text(
          formData,
          `subclass.${subclassIndex}.feature.${featureIndex}.name`,
          feature.name,
        ),
        level:
          Number(
            text(
              formData,
              `subclass.${subclassIndex}.feature.${featureIndex}.level`,
              String(feature.level ?? ""),
            ),
          ) || null,
        description: text(
          formData,
          `subclass.${subclassIndex}.feature.${featureIndex}.description`,
          feature.description,
        ),
        excluded:
          formData.get(`subclass.${subclassIndex}.feature.${featureIndex}.excluded`) === "on",
      })),
    }),
  );
  return candidateClassSchema.parse({
    ...fallback,
    name: text(formData, "name", fallback.name),
    description: text(formData, "description", fallback.description ?? "") || null,
    hitDie: Number.isInteger(hitDie) ? hitDie : null,
    primaryAbilities: list(
      text(formData, "primaryAbilities", fallback.primaryAbilities.join(", ")),
    ),
    savingThrowProficiencies: list(
      text(formData, "savingThrowProficiencies", fallback.savingThrowProficiencies.join(", ")),
    ),
    armorProficiencies: list(
      text(formData, "armorProficiencies", fallback.armorProficiencies.join(", ")),
    ),
    weaponProficiencies: list(
      text(formData, "weaponProficiencies", fallback.weaponProficiencies.join(", ")),
    ),
    toolProficiencies: list(
      text(formData, "toolProficiencies", fallback.toolProficiencies.join(", ")),
    ),
    progression,
    features,
    subclasses,
  });
}

export function candidateFeatFromFormData(
  formData: FormData,
  fallback: CandidateFeatData,
): CandidateFeatData {
  const repeatable = text(
    formData,
    "repeatable",
    fallback.repeatable === null ? "" : String(fallback.repeatable),
  );
  return candidateFeatSchema.parse({
    name: text(formData, "name", fallback.name),
    prerequisiteText: text(formData, "prerequisiteText", fallback.prerequisiteText ?? "") || null,
    repeatable: repeatable === "" ? null : repeatable === "true",
    description: text(formData, "description", fallback.description),
  });
}
