ALTER TABLE "Class"
  ADD CONSTRAINT "Class_hitDie_check" CHECK ("hitDie" IN (6, 8, 10, 12));

ALTER TABLE "ClassProgressionLevel"
  ADD CONSTRAINT "ClassProgressionLevel_level_check" CHECK ("level" BETWEEN 1 AND 20);

ALTER TABLE "ClassFeature"
  ADD CONSTRAINT "ClassFeature_level_check" CHECK ("level" BETWEEN 1 AND 20);

ALTER TABLE "SubclassFeature"
  ADD CONSTRAINT "SubclassFeature_level_check" CHECK ("level" BETWEEN 1 AND 20);
