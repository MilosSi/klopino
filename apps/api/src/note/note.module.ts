import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NoteController } from './note.controller';
import { NoteService } from './note.service';

// Venue notes. AuthModule exports the guards; DB_CLIENT and
// AuditService are global. Owners author/manage notes; staff read the Danas
// strip — authority is decided in the service against the session scope.
@Module({
  imports: [AuthModule],
  controllers: [NoteController],
  providers: [NoteService],
})
export class NoteModule {}
