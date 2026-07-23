import type { MigrationInterface, QueryRunner } from 'typeorm';

export class PublishStatusAuthority2026071500000 implements MigrationInterface {
  name = 'PublishStatusAuthority2026071500000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regclass(format('%I.%I', current_schema(), 'pub_dashboard_publish')) IS NOT NULL
           AND to_regclass(format('%I.%I', current_schema(), 'dashboard_publish_bundle')) IS NOT NULL THEN
          UPDATE pub_dashboard_publish publish
          SET publish_status = 'published'
          WHERE publish.active_publish_revision IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM dashboard_publish_bundle bundle
              WHERE bundle.dashboard_id = publish.dashboard_id
                AND bundle.publish_revision = publish.active_publish_revision
            );

          UPDATE pub_dashboard_publish publish
          SET publish_status = 'draft'
          WHERE (publish.active_publish_revision IS NULL
             OR NOT EXISTS (
                SELECT 1
                FROM dashboard_publish_bundle bundle
                WHERE bundle.dashboard_id = publish.dashboard_id
                  AND bundle.publish_revision = publish.active_publish_revision
             ))
            AND publish.publish_status NOT IN ('offline');
        END IF;
      END $$;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regclass(format('%I.%I', current_schema(), 'pub_dashboard_publish')) IS NOT NULL THEN
          UPDATE pub_dashboard_publish
          SET publish_status = 'draft'
          WHERE active_publish_revision IS NULL
            AND publish_status NOT IN ('offline');
        END IF;
      END $$;
    `);
  }
}
