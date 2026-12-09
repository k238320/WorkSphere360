import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  Query,
  Put,
  UseGuards,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { memoryStorage } from 'multer';
import { UserService } from './user.service';
import { LoginUserInterface, changePassowrdUserDto } from './interface';
import { AuthGuard } from 'src/auth/auth.guard';
import { JobfairUserInterface } from './interface/jobfair-user.interface';
import { FastifyFileInterceptor } from 'src/fastify-file-upload/fastify-file-interceptor';

@Controller('user')
export class UserController {
  constructor(private userService: UserService) {}

  @Get()
  async getUser(@Query() query: any) {
    return await this.userService.getUser(query);
  }

  @UseGuards(AuthGuard)
  @Post()
  async createUser(@Body() dto: any) {
    return await this.userService.createUser(dto);
  }

  @UseGuards(AuthGuard)
  @Post('import')
  @UseInterceptors(
    FastifyFileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024 },
      fileFilter: (_request, file, callback) => {
        if (/\.(xlsx|csv)$/i.test(file.originalname)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
    }),
  )
  async importUsers(@UploadedFile() file: Express.Multer.File) {
    return await this.userService.importUsers(file);
  }

  @UseGuards(AuthGuard)
  @Put(':id')
  async updateUser(@Param('id') id: string, @Body() dto: any) {
    return await this.userService.updateUser(id, dto);
  }

  @Post('/login')
  async login(@Body() dto: LoginUserInterface) {
    console.log('dto');
    return await this.userService.login(dto);
  }

  @Post('/jobfair')
  async jobfair(@Body() dto: JobfairUserInterface) {
    return await this.userService.jobfairUser(dto);
  }

  @Post('/verifyOtp')
  async verifyToken(@Body() dto: any) {
    return await this.userService.verifyToken(dto);
  }

  @UseGuards(AuthGuard)
  @Post('/change-password')
  async changePassowrd(
    @Body() dto: changePassowrdUserDto,
    @Req() request: any,
  ) {
    return await this.userService.changePassowrd(dto, request);
  }

  @UseGuards(AuthGuard)
  @Get('/project-managers')
  async getPM() {
    return await this.userService.getPM();
  }

  @Post('forgot-password')
  async forgotPassword(@Body() body: { email: string }) {
    return await this.userService.forgotPassword(body);
  }

  @Post('reset-password')
  async resetPassword(
    @Body() body: { reset_token: string; new_password: string },
  ) {
    return await this.userService.resetPassword(body);
  }

  @UseGuards(AuthGuard)
  @Get('listing')
  getForListing(@Query() query: any) {
    return this.userService.listing(query);
  }

  @UseGuards(AuthGuard)
  @Get('userDropdown')
  userDropdown() {
    return this.userService.userDropDown1();
  }

  @UseGuards(AuthGuard)
  @Get(':id')
  async findOne(@Param('id') id: string) {
    return await this.userService.findOne(id);
  }

  @UseGuards(AuthGuard)
  @Get('/userConstants')
  async userConstants(@Req() request: any) {
    return await this.userService.userConstants(request);
  }

  @UseGuards(AuthGuard)
  @Post('/updateUserConstants')
  async updateUserConstants(@Req() request: any, @Body() body: any) {
    return await this.userService.updateUserConstants(request, body);
  }

  @UseGuards(AuthGuard)
  @Post('/apps')
  async addApps(@Req() request: any, @Body() body: any) {
    return await this.userService.addApps(request, body);
  }
}
