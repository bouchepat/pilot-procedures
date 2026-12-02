import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller.js';
import { IfrProceduresModule } from './ifr-procedures/ifr-procedures.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'mysql' as const,
        host: config.get<string>('DB_HOST', 'localhost'),
        port: Number(config.get<string>('DB_PORT', '3306')),
        username: config.get<string>('DB_USER', 'pilot'),
        password: config.get<string>('DB_PASSWORD', 'pilot'),
        database: config.get<string>('DB_NAME', 'pilot'),
        autoLoadEntities: true,
        // Tables are created from the entities. Turn this off and add
        // migrations before the data matters.
        synchronize: config.get<string>('DB_SYNCHRONIZE', 'true') !== 'false',
        retryAttempts: 20,
        retryDelay: 3000,
      }),
    }),
    IfrProceduresModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
