-- Recuperación de contraseña: se guarda solo el hash SHA-256 del token que
-- va en el enlace del correo, con su caducidad.
ALTER TABLE "User" ADD COLUMN "password_reset_token" TEXT;
ALTER TABLE "User" ADD COLUMN "password_reset_expires" TIMESTAMP(3);

CREATE UNIQUE INDEX "User_password_reset_token_key" ON "User"("password_reset_token");
