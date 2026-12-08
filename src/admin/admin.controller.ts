import { Controller, Post, Body, UseGuards, HttpStatus, HttpException, Param } from '@nestjs/common';
import { AdminService } from './admin.service';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { RolesGuard } from '../guards/roles.guard';
import { Roles } from '../guards/roles.decorator';

// Solo administradores autenticados: JWT válido y rol 'admin'.
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
@Controller('admin')
export class AdminController {
    constructor(private readonly adminService: AdminService) {}

    // POST /admin/wipedb
    @Post('wipedb')
    async wipeDatabase() {
        const message = await this.adminService.wipeAndRebuildDb();
        // It's good practice to return a 200 OK even for destructive actions, but logging success is key.
        return { status: "Success", message: message };
    }

    // POST /admin/users/:userId/enable
    @Post('users/:userId/enable')
    async enableUser(@Body() body: { enable: boolean }, @Param('userId') userId: string) {
        if (!body.enable) {
            throw new HttpException('Must provide enable: true', HttpStatus.BAD_REQUEST);
        }
        
        // Assumes userId is sent correctly from context/body
        await this.adminService.enableUser(userId);
        return { status: "Success", message: `User ${userId} is now enabled.` };
    }

    // GET /admin/migration-status
    @Post('migration-status')
    async getMigrationStatus() {
        const status = await this.adminService.getMigrationStatus();
        return { status: "Success", data: status };
    }
}