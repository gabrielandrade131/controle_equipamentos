/*
  Warnings:

  - You are about to drop the column `fabricanteEquipamento` on the `Manutencao` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Manutencao" DROP COLUMN "fabricanteEquipamento",
ADD COLUMN     "localManutencao" TEXT;
