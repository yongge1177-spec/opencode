import { relations } from 'drizzle-orm';
import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const waProjectsDb = pgTable('wa_projects_db', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  buyerName: text('buyer_name').notNull(),
  buyerPhone: text('buyer_phone').notNull(),
  projectName: text('project_name').notNull(),
  status: text('status').notNull(),
  cloudflareUrl: text('cloudflare_url'),
  hostingStatus: text('hosting_status').notNull(),
  hostingUrl: text('hosting_url'),
  zipSent: text('zip_sent').notNull(),
  clientApprovedFinal: text('client_approved_final').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const usersRelations = relations(users, ({ many }) => ({
  projects: many(waProjectsDb),
}));

export const waProjectsRelations = relations(waProjectsDb, ({ one }) => ({
  owner: one(users, {
    fields: [waProjectsDb.userId],
    references: [users.id],
  }),
}));
