<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Chat extends Model
{
    protected $fillable = [
        'room_id',
        'sender_name',
        'message',
    ];

    public function room()
    {
        return $this->belongsTo(Room::class);
    }
}
