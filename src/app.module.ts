import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { TunakoModule } from '@tunako/nest';
import { HomeCards } from './cards';
import { HomeModule } from './home.module';

@Module({
  imports: [
    TunakoModule.forRoot({
      app: 'home',
      migrationsDir: join(__dirname, '..', 'migrations'),
      cards: HomeCards,
    }),
    HomeModule,
  ],
})
export class AppModule {}
