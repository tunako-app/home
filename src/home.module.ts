import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { Backups } from './backups';
import { HomeConsumers } from './consumers';
import { Journal } from './journal';
import { MeController } from './me.controller';
import { Privacy } from './privacy';
import { Tiles } from './tiles';
import { TodoService } from './todo';
import { Who } from './who';

@Module({
  controllers: [MeController, AdminController],
  providers: [Who, Journal, Tiles, TodoService, Privacy, Backups, HomeConsumers],
})
export class HomeModule {}
