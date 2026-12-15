ALTER TABLE `rentals` ADD `valor_diaria` decimal(14,2);
--> statement-breakpoint
ALTER TABLE `rentals` ADD `pagamento_status` enum('aberto','pago') NOT NULL DEFAULT 'aberto';
--> statement-breakpoint
ALTER TABLE `rentals` ADD `pago_em` timestamp;
--> statement-breakpoint
ALTER TABLE `rentals` ADD `pago_na_retirada` boolean NOT NULL DEFAULT false;
--> statement-breakpoint
UPDATE `rentals` SET `pagamento_status` = 'pago', `pago_na_retirada` = true;
