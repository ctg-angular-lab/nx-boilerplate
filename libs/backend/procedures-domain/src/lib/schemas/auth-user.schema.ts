import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import {
  IAuthUser,
  UserAccountStatus,
  UserRole,
} from '@nx-boilerplate/api-interfaces';

export type AuthUserDocument = HydratedDocument<AuthUser>;

@Schema({ collection: 'auth-users', timestamps: true })
export class AuthUser implements IAuthUser {
  @Prop({
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    index: true,
  })
  email!: string;

  @Prop({ trim: true, index: true })
  cedula?: string;

  @Prop({ required: true, trim: true })
  nombre_completo!: string;

  @Prop({ required: true, trim: true })
  nombres!: string;

  @Prop({ required: true, trim: true })
  apellidos!: string;

  @Prop({ trim: true })
  celular?: string;

  @Prop({ trim: true })
  avatarUrl?: string;

  @Prop({ required: true, index: true })
  consultorioId!: string;

  @Prop({ required: true, trim: true })
  nombre_consultorio!: string;

  @Prop({
    type: String,
    required: true,
    enum: ['Super_Admin', 'Medico_Afiliado', 'Recepcionista'],
    default: 'Super_Admin',
  })
  rol!: UserRole;

  @Prop({ type: [String], default: [] })
  customPermissions!: string[];

  @Prop({ default: false })
  isCalendarLinked!: boolean;

  @Prop({ type: String, select: false })
  encryptedRefreshToken?: string;

  @Prop({
    type: String,
    required: true,
    enum: ['INVITED', 'ACTIVE', 'INACTIVE'],
    default: 'ACTIVE',
  })
  status!: UserAccountStatus;
}

export const AuthUserSchema = SchemaFactory.createForClass(AuthUser);
