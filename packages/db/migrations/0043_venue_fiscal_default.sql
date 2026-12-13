-- New venues default to the product's current name; existing venues keep their value.
ALTER TABLE "venues" ALTER COLUMN "fiscal_article_name" SET DEFAULT 'Klopino kesa';
