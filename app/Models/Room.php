<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Room extends Model
{
    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = [
        'id',
        'name',
        'host_id',
        'is_active',
    ];

    public function chats()
    {
        return $this->hasMany(Chat::class);
    }
}
