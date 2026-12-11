const mongoose = require('mongoose');

const CONCERT_STATUS = Object.freeze({
  DRAFT: 'DRAFT',
  PUBLISHED: 'PUBLISHED',
  SOLDOUT: 'SOLDOUT',
  CANCELLED: 'CANCELLED',
  COMPLETED: 'COMPLETED'
});

const categoryConfigSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      enum: ['VIP', 'PLATINUM', 'GOLD', 'SILVER', 'GENERAL']
    },
    name: {
      type: String,
      required: true,
      trim: true
    },
    price: {
      type: Number,
      required: true,
      min: [0, 'Price must be non-negative']
    },
    color: {
      type: String,
      default: '#6366f1'
    },
    totalSeats: {
      type: Number,
      default: 0,
      min: 0
    }
  },
  { _id: false }
);

const concertSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Concert title is required'],
      trim: true,
      maxlength: 160
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },
    artist: {
      type: String,
      required: [true, 'Artist name is required'],
      trim: true,
      maxlength: 120
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
      maxlength: 4000
    },
    venue: {
      type: String,
      required: [true, 'Venue is required'],
      trim: true
    },
    city: {
      type: String,
      required: [true, 'City is required'],
      trim: true
    },
    country: {
      type: String,
      default: 'India',
      trim: true
    },
    eventDate: {
      type: Date,
      required: [true, 'Event date is required']
    },
    doorsOpenAt: {
      type: Date,
      default: null
    },
    bookingOpenAt: {
      type: Date,
      required: [true, 'Booking open timestamp is required']
    },
    bannerUrl: {
      type: String,
      default: ''
    },
    status: {
      type: String,
      enum: Object.values(CONCERT_STATUS),
      default: CONCERT_STATUS.DRAFT
    },
    categories: {
      type: [categoryConfigSchema],
      default: []
    },
    totalSeats: {
      type: Number,
      default: 0,
      min: 0
    },
    bookedSeatsCount: {
      type: Number,
      default: 0,
      min: 0
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

// Index: Supports public concert listing filtered by PUBLISHED status and sorted chronologically by eventDate.
concertSchema.index({ status: 1, eventDate: 1 });
// Index: Supports city-based discovery filters for active concerts.
concertSchema.index({ city: 1, status: 1, eventDate: 1 });
// Index: Supports checking concerts whose booking window has just opened.
concertSchema.index({ bookingOpenAt: 1 });

const Concert = mongoose.model('Concert', concertSchema);

module.exports = { Concert, CONCERT_STATUS };
