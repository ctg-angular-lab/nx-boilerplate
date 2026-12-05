import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type DoctorCalendarTokenDocument = HydratedDocument<DoctorCalendarTokenReadModel>;

@Schema({ collection: 'auth-users', timestamps: false })
export class DoctorCalendarTokenReadModel {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email!: string;

  @Prop({ default: false })
  isCalendarLinked!: boolean;

  @Prop({ type: String })
  encryptedRefreshToken?: string;
}

export const DoctorCalendarTokenSchema =
  SchemaFactory.createForClass(DoctorCalendarTokenReadModel);
